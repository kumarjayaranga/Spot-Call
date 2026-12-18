//! On-disk storage. One small embedded database file (redb, pure Rust).
//! Users and channels are also cached in memory by `App`; messages are only
//! ever read from disk in pages, so memory use does not grow with history.

use redb::{Database, ReadableTable, TableDefinition, WriteTransaction};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;

pub type Res<T> = Result<T, Box<dyn std::error::Error + Send + Sync>>;

const USERS: TableDefinition<u64, &[u8]> = TableDefinition::new("users");
const SESSIONS: TableDefinition<&str, u64> = TableDefinition::new("sessions");
const CHANNELS: TableDefinition<u64, &[u8]> = TableDefinition::new("channels");
const MESSAGES: TableDefinition<(u64, u64), &[u8]> = TableDefinition::new("messages");
const FILES: TableDefinition<&str, &[u8]> = TableDefinition::new("files");
const META: TableDefinition<&str, &str> = TableDefinition::new("meta");

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Admin,
    Member,
}

impl Role {
    pub fn rank(self) -> u8 {
        match self {
            Role::Owner => 3,
            Role::Admin => 2,
            Role::Member => 1,
        }
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct User {
    pub id: u64,
    pub name: String,
    pub salt: String,
    pub hash: String,
    pub role: Role,
    #[serde(default)]
    pub banned: bool,
    pub created: u64,
    /// Profile picture: a file in the data folder's "avatars" folder
    /// (32 hex digits and an image extension).
    #[serde(default)]
    pub avatar: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Channel {
    pub id: u64,
    pub name: String,
    /// "text" or "voice"
    pub kind: String,
    #[serde(default)]
    pub topic: String,
    pub pos: u64,
    /// Only `members` (and staff) see the channel.
    #[serde(default)]
    pub private: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub members: Vec<u64>,
    /// A temporary channel is deleted at this time (milliseconds).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires: Option<u64>,
    /// Disappearing messages: deleted this many seconds after they were
    /// sent. 0 keeps them.
    #[serde(default)]
    pub vanish: u64,
    /// Only messages from this id on disappear: those sent before the
    /// timer was switched on are kept.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub vanish_from: u64,
}

fn is_zero(v: &u64) -> bool {
    *v == 0
}

#[derive(Serialize, Deserialize, Clone)]
pub struct FileMeta {
    pub id: String,
    pub name: String,
    pub size: u64,
    pub mime: String,
    #[serde(default)]
    pub by: u64,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ReplyRef {
    pub id: u64,
    pub author: u64,
    pub text: String,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Message {
    pub id: u64,
    pub channel: u64,
    pub author: u64,
    pub content: String,
    pub ts: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub edited: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<FileMeta>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply: Option<ReplyRef>,
}

pub struct Store {
    db: Database,
}

/// One counter gives ids to users, channels and messages.
fn next_id(w: &WriteTransaction) -> Res<u64> {
    let mut t = w.open_table(META)?;
    let cur: u64 = t
        .get("seq")?
        .and_then(|v| v.value().parse().ok())
        .unwrap_or(0);
    let n = cur + 1;
    t.insert("seq", n.to_string().as_str())?;
    Ok(n)
}

impl Store {
    pub fn open(path: &Path) -> Res<Self> {
        // The default page cache is far larger than a chat server needs.
        let db = Database::builder()
            .set_cache_size(8 * 1024 * 1024)
            .create(path)?;
        let w = db.begin_write()?;
        {
            w.open_table(USERS)?;
            w.open_table(SESSIONS)?;
            w.open_table(CHANNELS)?;
            w.open_table(MESSAGES)?;
            w.open_table(FILES)?;
            w.open_table(META)?;
        }
        w.commit()?;
        Ok(Store { db })
    }

    // ---- meta -------------------------------------------------------------

    pub fn meta_get(&self, key: &str) -> Res<Option<String>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(META)?;
        let v = t.get(key)?.map(|v| v.value().to_string());
        Ok(v)
    }

    pub fn meta_set(&self, key: &str, val: &str) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(META)?;
            t.insert(key, val)?;
        }
        w.commit()?;
        Ok(())
    }

    // ---- users ------------------------------------------------------------

    pub fn users(&self) -> Res<Vec<User>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(USERS)?;
        let mut out = Vec::new();
        for item in t.iter()? {
            let (_, v) = item?;
            out.push(serde_json::from_slice(v.value())?);
        }
        Ok(out)
    }

    pub fn create_user(&self, name: &str, salt: &str, hash: &str, role: Role, now: u64) -> Res<User> {
        let w = self.db.begin_write()?;
        let id = next_id(&w)?;
        let u = User {
            id,
            name: name.to_string(),
            salt: salt.to_string(),
            hash: hash.to_string(),
            role,
            banned: false,
            created: now,
            avatar: None,
        };
        {
            let mut t = w.open_table(USERS)?;
            t.insert(id, serde_json::to_vec(&u)?.as_slice())?;
        }
        w.commit()?;
        Ok(u)
    }

    pub fn put_user(&self, u: &User) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(USERS)?;
            t.insert(u.id, serde_json::to_vec(u)?.as_slice())?;
        }
        w.commit()?;
        Ok(())
    }

    // ---- sessions (key = SHA-256 of the login token) ------------------------

    pub fn session_put(&self, key: &str, uid: u64) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(SESSIONS)?;
            t.insert(key, uid)?;
        }
        w.commit()?;
        Ok(())
    }

    pub fn session_get(&self, key: &str) -> Res<Option<u64>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(SESSIONS)?;
        let v = t.get(key)?.map(|v| v.value());
        Ok(v)
    }

    pub fn session_del(&self, key: &str) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(SESSIONS)?;
            t.remove(key)?;
        }
        w.commit()?;
        Ok(())
    }

    /// Sign a user out everywhere, optionally keeping one session.
    pub fn sessions_del_user(&self, uid: u64, keep: Option<&str>) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(SESSIONS)?;
            let mut keys = Vec::new();
            for item in t.iter()? {
                let (k, v) = item?;
                if v.value() == uid && Some(k.value()) != keep {
                    keys.push(k.value().to_string());
                }
            }
            for k in keys {
                t.remove(k.as_str())?;
            }
        }
        w.commit()?;
        Ok(())
    }

    // ---- channels ---------------------------------------------------------

    pub fn channels(&self) -> Res<Vec<Channel>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(CHANNELS)?;
        let mut out: Vec<Channel> = Vec::new();
        for item in t.iter()? {
            let (_, v) = item?;
            out.push(serde_json::from_slice(v.value())?);
        }
        out.sort_by_key(|c| c.pos);
        Ok(out)
    }

    pub fn create_channel(&self, name: &str, kind: &str) -> Res<Channel> {
        let w = self.db.begin_write()?;
        let id = next_id(&w)?;
        let c = Channel {
            id,
            name: name.to_string(),
            kind: kind.to_string(),
            topic: String::new(),
            pos: id,
            private: false,
            members: Vec::new(),
            expires: None,
            vanish: 0,
            vanish_from: 0,
        };
        {
            let mut t = w.open_table(CHANNELS)?;
            t.insert(id, serde_json::to_vec(&c)?.as_slice())?;
        }
        w.commit()?;
        Ok(c)
    }

    pub fn put_channel(&self, c: &Channel) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(CHANNELS)?;
            t.insert(c.id, serde_json::to_vec(c)?.as_slice())?;
        }
        w.commit()?;
        Ok(())
    }

    /// Deletes a channel and its messages. Returns the ids of attached files
    /// so the caller can remove them from disk.
    pub fn delete_channel(&self, id: u64) -> Res<Vec<String>> {
        let w = self.db.begin_write()?;
        let mut files = Vec::new();
        {
            let mut c = w.open_table(CHANNELS)?;
            c.remove(id)?;
            let mut m = w.open_table(MESSAGES)?;
            let mut keys = Vec::new();
            for item in m.range((id, 0u64)..(id + 1, 0u64))? {
                let (k, v) = item?;
                keys.push(k.value());
                if let Ok(msg) = serde_json::from_slice::<Message>(v.value()) {
                    files.extend(msg.files.into_iter().map(|f| f.id));
                }
            }
            for k in keys {
                m.remove(k)?;
            }
            let mut f = w.open_table(FILES)?;
            for fid in &files {
                f.remove(fid.as_str())?;
            }
        }
        w.commit()?;
        Ok(files)
    }

    // ---- messages ---------------------------------------------------------

    /// `None` when an attached file is no longer known (the upload cleanup
    /// removed it). Checked inside this write transaction, so the cleanup,
    /// which runs in one too, can never delete a file a message just got.
    pub fn add_message(
        &self,
        channel: u64,
        author: u64,
        content: String,
        files: Vec<FileMeta>,
        reply: Option<ReplyRef>,
        now: u64,
    ) -> Res<Option<Message>> {
        let w = self.db.begin_write()?;
        {
            let t = w.open_table(FILES)?;
            for f in &files {
                if t.get(f.id.as_str())?.is_none() {
                    return Ok(None);
                }
            }
        }
        let id = next_id(&w)?;
        let m = Message {
            id,
            channel,
            author,
            content,
            ts: now,
            edited: None,
            files,
            reply,
        };
        {
            let mut t = w.open_table(MESSAGES)?;
            t.insert((channel, id), serde_json::to_vec(&m)?.as_slice())?;
        }
        w.commit()?;
        Ok(Some(m))
    }

    pub fn get_message(&self, channel: u64, id: u64) -> Res<Option<Message>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(MESSAGES)?;
        let m = match t.get((channel, id))? {
            Some(v) => Some(serde_json::from_slice(v.value())?),
            None => None,
        };
        Ok(m)
    }

    pub fn put_message(&self, m: &Message) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(MESSAGES)?;
            t.insert((m.channel, m.id), serde_json::to_vec(m)?.as_slice())?;
        }
        w.commit()?;
        Ok(())
    }

    /// Deletes the messages of `channel` with an id from `from` on that
    /// were sent before `before` (ms). Returns their ids and attached files.
    pub fn delete_messages_before(&self, channel: u64, from: u64, before: u64) -> Res<(Vec<u64>, Vec<String>)> {
        // Mostly nothing is due: find out in a read transaction first.
        let mut found = Vec::new();
        {
            let r = self.db.begin_read()?;
            let t = r.open_table(MESSAGES)?;
            for item in t.range((channel, from)..(channel + 1, 0u64))? {
                let (k, v) = item?;
                let Ok(m) = serde_json::from_slice::<Message>(v.value()) else { continue };
                // Ids grow with time: stop at the first message still kept.
                if m.ts >= before {
                    break;
                }
                found.push(k.value().1);
            }
        }
        if found.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        let w = self.db.begin_write()?;
        let mut ids = Vec::new();
        let mut files = Vec::new();
        {
            let mut t = w.open_table(MESSAGES)?;
            for id in found {
                let Some(m) = t.get((channel, id))?.and_then(|v| serde_json::from_slice::<Message>(v.value()).ok()) else {
                    continue;
                };
                if m.ts >= before {
                    continue;
                }
                files.extend(m.files.into_iter().map(|f| f.id));
                t.remove((channel, id))?;
                ids.push(id);
            }
            let mut f = w.open_table(FILES)?;
            for fid in &files {
                f.remove(fid.as_str())?;
            }
        }
        w.commit()?;
        Ok((ids, files))
    }

    pub fn delete_message(&self, channel: u64, id: u64) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(MESSAGES)?;
            let files: Vec<String> = match t.get((channel, id))? {
                Some(v) => serde_json::from_slice::<Message>(v.value())
                    .map(|m| m.files.into_iter().map(|f| f.id).collect())
                    .unwrap_or_default(),
                None => Vec::new(),
            };
            t.remove((channel, id))?;
            let mut f = w.open_table(FILES)?;
            for fid in &files {
                f.remove(fid.as_str())?;
            }
        }
        w.commit()?;
        Ok(())
    }

    /// Up to `limit` messages older than `before` (or the newest ones),
    /// returned oldest first.
    pub fn history(&self, channel: u64, before: Option<u64>, limit: usize) -> Res<Vec<Message>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(MESSAGES)?;
        let end = match before {
            Some(b) => (channel, b),
            None => (channel + 1, 0),
        };
        let mut out: Vec<Message> = Vec::with_capacity(limit);
        for item in t.range((channel, 0u64)..end)?.rev().take(limit) {
            let (_, v) = item?;
            out.push(serde_json::from_slice(v.value())?);
        }
        out.reverse();
        Ok(out)
    }

    /// Newest message id in a channel, 0 when empty.
    pub fn last_id(&self, channel: u64) -> Res<u64> {
        let r = self.db.begin_read()?;
        let t = r.open_table(MESSAGES)?;
        let mut range = t.range((channel, 0u64)..(channel + 1, 0u64))?;
        let id = match range.next_back() {
            Some(item) => item?.0.value().1,
            None => 0,
        };
        Ok(id)
    }

    // ---- uploaded files ---------------------------------------------------

    pub fn file_put(&self, f: &FileMeta) -> Res<()> {
        let w = self.db.begin_write()?;
        {
            let mut t = w.open_table(FILES)?;
            t.insert(f.id.as_str(), serde_json::to_vec(f)?.as_slice())?;
        }
        w.commit()?;
        Ok(())
    }

    pub fn file_get(&self, id: &str) -> Res<Option<FileMeta>> {
        let r = self.db.begin_read()?;
        let t = r.open_table(FILES)?;
        let f = match t.get(id)? {
            Some(v) => Some(serde_json::from_slice(v.value())?),
            None => None,
        };
        Ok(f)
    }

    /// Of the given upload ids, forgets those that no message uses and
    /// returns them, so the caller can delete the files from disk.
    pub fn drop_unused_files(&self, ids: &[String]) -> Res<Vec<String>> {
        // Usually every old file is attached somewhere: find that out in a
        // read transaction first, which does not hold up new messages.
        {
            let r = self.db.begin_read()?;
            if unreferenced(&r.open_table(MESSAGES)?, ids)?.is_empty() {
                return Ok(Vec::new());
            }
        }
        // Scan again in the write transaction that deletes, so a message
        // sent in between is seen (add_message checks FILES in its own).
        let w = self.db.begin_write()?;
        let unused = {
            let unused = unreferenced(&w.open_table(MESSAGES)?, ids)?;
            let mut t = w.open_table(FILES)?;
            for id in &unused {
                t.remove(*id)?;
            }
            unused
        };
        w.commit()?;
        Ok(unused.into_iter().map(str::to_string).collect())
    }
}

/// The ids no message has as an attachment.
fn unreferenced<'a>(
    messages: &impl ReadableTable<(u64, u64), &'static [u8]>,
    ids: &'a [String],
) -> Res<HashSet<&'a str>> {
    // Only the attachment ids are read, so rows of any age decode.
    #[derive(Deserialize)]
    struct Id {
        id: String,
    }
    #[derive(Deserialize)]
    struct Files {
        #[serde(default)]
        files: Vec<Id>,
    }
    let mut unused: HashSet<&str> = ids.iter().map(String::as_str).collect();
    for item in messages.iter()? {
        let (_, v) = item?;
        // A message that cannot be read stops the cleanup (the `?`) rather
        // than risk deleting a file it uses.
        let msg: Files = serde_json::from_slice(v.value())?;
        for f in msg.files {
            unused.remove(f.id.as_str());
        }
    }
    Ok(unused)
}
