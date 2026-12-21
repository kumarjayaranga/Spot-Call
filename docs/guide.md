# Spot guide

Everything in detail. For the short version, see the [README](../README.md).

- [Install](#install)
- [Host a server](#host-a-server)
- [Join a server](#join-a-server)
- [How joining over the internet works](#how-joining-over-the-internet-works)
- [Voice settings](#voice-settings)
- [Video and screen share quality](#video-and-screen-share-quality)
- [Same Wi-Fi, no install](#same-wi-fi-no-install)
- [Memory use](#memory-use)
- [Console server](#console-server)
- [Roles and safety](#roles-and-safety)
- [Known limits](#known-limits)
- [Files and downloads](#files-and-downloads)
- [Where data lives](#where-data-lives)
- [Build from source](#build-from-source)

## Install

1. Download `Spot.exe` from the [latest release](https://github.com/kumarjayaranga/Spot-Call/releases/latest) and run it.
2. Click **Install**. It copies itself to your user Programs folder and
   adds Desktop and Start Menu shortcuts. No administrator rights needed.

Windows may show a "Windows protected your PC" notice the first time,
because the program is not code-signed. Choose **More info**, then **Run
anyway**. The program needs the WebView2 runtime, which Windows 10 and 11
include; on older Windows 10 installs you may need to install it from Microsoft first.

To remove it, run `Uninstall.cmd` in the install folder
(`%LOCALAPPDATA%\Programs\Spot`). It asks whether to keep your data.

**Updating:** the installed program looks for new versions itself. When
there is one, a bar in the window says so, with **Update now**
and **Later**. Update now downloads the new version, installs it and
restarts Spot. In **Settings → Updates** you can check by hand with
**Check now**, and turn on **Update automatically** so new versions are
installed without asking. That switch can be changed on Spot's start
screen or while you are on your own server, not from a server you joined.
Your server, accounts, messages and invite code stay the same.

On a server you joined, choose **Download** first. Once the update is ready,
choose **Restart to finish** and confirm in the Windows dialog. Restarting
disconnects your call and briefly stops any server you host. If you see
**Open start screen**, go there and choose **Restart now**.

To update by hand instead: quit the running copy (tray icon, right-click,
**Quit**), then open the new `Spot.exe` and click **Install**. If you
used the program without installing it, Install moves its data into the
install folder.

**Coming from MA Servers or Mawa Ahenawada** (the earlier names): quit the
old copy from its tray icon, then run `Spot.exe` and click **Install**.
Spot moves the old server's data (accounts, messages, invite code) into
`%LOCALAPPDATA%\Programs\Spot`, removes the old program file and
shortcuts, and leaves a copy of the old data in
`%LOCALAPPDATA%\Programs\MA Servers\data` as a backup. Delete that
folder once you are happy. Invite codes now start with `spot-`; old
`ma-` codes still work.

## Host a server

1. Open Spot and click **Start hosting**.
2. If Windows Firewall asks, choose **Allow**.
3. Create the first account. The first account is the owner, and it can
   only be created on the host PC itself, so nobody else can take the
   server before you.
4. Click **Copy invite link** and send the link to your friends.

The same link works for everyone, on any network, until the owner makes a new one:

- With Spot installed, it opens Spot and joins by itself. The browser may
  ask once whether to open Spot.
- Without Spot, the page shows **Download Spot** and **Join in browser**.
  After installing, Spot asks once whether to join that server.

The owner can set a **password for the link** in the same window (click the
link icon at the top left). **Generate** makes
one up. The link stays the same; send the password
separately. People who already have an account do not need it.

**New link**, in the same window, replaces the invite link. From then on
nobody can create an account with the old one, also not with a copy of it.
Members stay, and sign in as before. Every member can see and copy the
current link, so ban unwanted people first.

Closing the window keeps the server running in the system tray; use the
tray icon to open it again or to quit.

## Join a server

Open the invite link. That is all; then create an account. Anyone who has
the link can create one, unless the owner has set an invite password: then
new people have to type that too.

You can also paste the link into **Join a server** in Spot.

Servers you joined stay in the **Recent** list.

## How joining over the internet works

A PC behind a home router cannot be reached from outside, so the host
makes an outgoing connection instead. Spot uses the open-source
[iroh](https://github.com/n0-computer/iroh) library for this:

- The invite code starts with the host's public key. After **New link**, it
  also ends in a part that new people need to create an account.
- The private key that matches it is the file `data/internet.key`. Keep it private; back it up with the rest
  of `data` to keep the same invite code on a new PC.
- The two PCs first meet through a public relay server and then switch to
  a direct connection when their routers allow it. If they do not, data
  keeps flowing through the relay, which is slower (about 100 KB/s in our
  test, fine for chat, slow for large files).
- Everything is encrypted between the two PCs. Relays cannot read it.
- The relays and the lookup service are run for free by the iroh project
  (number 0). They have no uptime guarantee, and we have not checked their
  usage terms or limits; the 100 KB/s above may be their limit. If they are down, joining by
  invite code does not work until they are back; joining on the same
  Wi-Fi still does.
- iroh may ask your router (UPnP) to open one port for its own encrypted
  traffic, to make direct connections more likely.

**Joining in a web browser:** a browser cannot use this connection, so it
needs an ordinary web address. While you host, Spot runs Cloudflare's
open-source program
[cloudflared](https://github.com/cloudflare/cloudflared), which gives your
server a temporary `https://….trycloudflare.com` address. No Cloudflare
account is needed.

- Spot downloads cloudflared once, the first time you host (56 MB), and
  checks it is exactly the expected file.
- The address changes each time you start hosting. Spot publishes the
  current one next to its iroh address, and the invite page finds it
  there. So the invite link stays the same, but browser guests have to
  sign in again after the host restarts Spot.
- **Cloudflare passes on everything browser guests send and receive, and
  could read it**, including their password for your server. People who
  join with the Spot program do not go through Cloudflare.
- Cloudflare offers this for free without any uptime guarantee and means
  it for testing. When it is down, joining with Spot still works.
- The console server can turn it off with `--no-browsers`.

Untick **Friends can join over the internet** before hosting to keep the
server on your own network only.

**Voice over the internet:** voice goes directly between members
(WebRTC) when their routers allow it, using a public STUN server to find
a path. When they do not, it goes through the host's Spot after a few
seconds. You can add servers of your own with `--ice`. Camera and screen sharing always go through the
host, see [Video and screen share quality](#video-and-screen-share-quality).

**Hide my IP in calls:** in a direct call, the people you talk to can see
your IP address. Turn on **Settings → Voice → Hide my IP in calls** to
send your voice only through the host. Spot then never makes a direct
connection to the other members.

- It hides your address from the other members, not from the host. The
  host's own address is not hidden from people with the invite code.
- It is off at first, and set for each server separately.
- Voice can lag more, and uses more of the host's upload.

## Voice settings

Open **Settings → Voice** (the sliders button beside your name).

- **Playback → Call volume** changes the voices and shared sound you
  hear, from 0% to 300%. **Reset** returns to 100%. Your microphone
  volume stays the same. On Android, press the phone's volume buttons
  during the call. Call volume can be lower than media volume. Raise
  Spot's playback slider gradually if speech is still quiet.
- **Noise cancellation.** *Standard* uses the noise suppression built
  into the web view, which removes steady noise such as fans. *Strong*
  uses RNNoise instead, a small AI noise filter that also takes out
  keyboard clicks, traffic, music and voices in the background. Where it
  cannot run, Spot uses Standard with its own noise gate, which turns the
  microphone down between your words. *Off* sends the microphone as it is.
- **Voice enhance** (on by default) removes low rumble and hum, adds a
  little clarity, and evens out loud and quiet speech, with a limiter so
  the result does not clip.
- **Echo cancellation** and **Automatic volume** are the web view's own.
- **Check your microphone** shows a live level bar. Outside a call
  nobody hears the test; in a call the bar shows what the others get.

All of these apply at once, also in the middle of a call. Strong noise
cancellation and voice enhance run on your own PC and use a little
processor time. Your voice is not sent anywhere for this.

**Other people's volume.** Click a person in a voice channel, or the
**…** button on their tile in the call, to set their volume from 0 to
300% or to **Mute for me**. Both are remembered on this device for each
person. Above 100% a limiter keeps loud voices from crackling.

**Call audio** in the call controls adjusts the whole call. Use **Deafen**
to silence playback and mute your microphone. To turn down a shared game
while keeping the player's voice, open **Screen playback** on that video
and change **Screen volume** or **Mute screen sound**.

**Mute for everyone.** Owners and admins see one more switch in a person's
volume controls. It mutes that person for the whole server until an admin
turns it off. Their microphone and shared computer sound are silenced.
They cannot unmute themselves. Admins can mute members. Only the owner
can mute an admin. The server remembers who is muted until it is restarted.

### Keyboard shortcuts

These work in the call view. Spot ignores them while you type or use a
menu or dialog. Press **?** or choose **Call audio → Keyboard shortcuts**
to see the list.

| Keys | Action |
| --- | --- |
| Shift + M | Mute or unmute the microphone |
| Shift + D | Deafen or undeafen |
| Shift + C | Turn the camera on or off |
| Shift + S | Start or stop sharing your screen |
| Shift + A | Open Call audio |
| Shift + I | Open connection diagnostics |

## Video and screen share quality

Choose **Start watching** on a camera or shared screen to watch it. On
small tiles, tap the play icon. To stop, move the pointer over the video
or tap it to reveal **Stop watching** (×). This also stops that screen's
sound. You stay in voice and can keep watching other tiles. Opening chat
pauses the picture but keeps the sound of the shares you chose. When a
person ends a share, their next share waits for you to start watching again.

### Choose your playback quality

Open **Screen playback** or **Camera playback** on a video you watch.
**Quality for you** applies to this stream alone. Your other videos and
everyone else's choices stay the same.

| Choice | Picture | When to use it |
| --- | --- | --- |
| Original (default) | As sent, including Source quality | Read small text or follow fast movement |
| 720p | Up to 1280×720 at 30 FPS | Reduce data use on a laptop or phone |
| 360p | Up to 640×360 at 15 FPS | Watch on a limited connection |

Spot preserves the aspect ratio, including portrait video. A smaller
source stays small. If a sender cannot produce your selected quality, Spot
switches to Original and tells you. You can stop watching to save data.

**Picture-in-picture** opens the video in a separate player when your
browser supports it. Use **Float in Spot** in the playback menu to keep
watching over chat. This is also the fallback when a separate window is
unavailable. While in chat, only the floating picture stays active. A
hidden browser tab pauses all pictures except a native picture-in-picture
window. Voice and selected screen sound continue when the browser allows.

**Who is watching?** Select the eye on your own camera or shared screen
to see names and playback choices. The count includes active video
subscriptions. Paused cameras and people keeping a screen's sound in chat
are listed separately. The list reports what Spot is sending. It cannot
tell whether a viewer has muted their speakers.

### Reconnecting and recovering video

If the connection to the room drops, Spot tries to rejoin voice for up to
45 seconds. **Cancel** stops this attempt. Your mute and deafen settings
stay in effect. Spot resumes watching only the same uninterrupted shares.
You choose when to turn your own camera or screen sharing back on. If your
browser pauses audio, select **Resume audio**.

If a picture stops arriving for about five seconds while you're watching,
Spot requests a fresh frame for that stream. **Recovering video…** means
it is waiting for playback to restart. You can still stop watching. A
screen with no movement can still be sending frames and needs no recovery.

### Sender quality and bandwidth

The sender chooses the resolution, frame rate and how to handle a slow
connection under **Delay** in Settings → Video or in the **Video quality**
menu in the call.

| Delay | On a slow connection |
| --- | --- |
| No delay | The picture stays live (0.3 to 1.2 seconds behind on slow connections in our tests, with a rare peak of a few seconds) and gets less sharp. When that is not enough, some pictures are left out. |
| Up to 10 seconds (the default) | Every picture stays sharp and arrives later, at most 10 seconds. |
| Up to 30 seconds | The same, at most 30 seconds. |

The sender's delay setting applies to every quality. A slow viewer can
fall behind or jump forward without lowering everyone else's quality.
The sender's own upload and processing capacity still affect all viewers.
Voice stays live.

Spot uploads one copy of each quality currently in use. For example, three
people watching at 720p share one upload. A fourth watching Original adds
one more encode and upload. Each viewer downloads only the selected video.
The host needs enough upload for all outgoing copies. Screen audio travels
once to the host while anyone subscribes to the screen, including sound
only. With no viewers, Spot pauses video upload and keeps local capture
ready. **Waiting for viewers** means the camera or share is still on.

Sender stats show the highest active quality and the combined video
bitrate across active qualities. Reduced qualities refresh still pictures
less often. The FPS on a still screen can be lower than the selected limit.

When two PCs cannot connect directly and everything takes a public relay
(about 100 KB/s in our test), there is far too little room for sharp video.

| | Resolution | Frame rate |
| --- | --- | --- |
| Camera | 360p, 480p, 720p, 1080p, 1440p, 4K | 15, 30, 60 FPS |
| Screen share | 720p, 1080p, 1440p, 4K | 15, 30, 60, 120 FPS |

Spot never enlarges a picture: a 1080p screen is sent as 1080p with 4K
chosen, and a camera that cannot reach the chosen setting sends its best.
**Source quality** requests the full screen or window at its own frame rate.
Capture, encoding, the network and playback can each limit the result.
Turn on **Settings → Video → Show call stats** to see the size, frames per
second, bandwidth and delay at the top of a picture. With stats off, the
screen share keeps a short quality summary next to the person's name.

Choose the signal bars in the call header or **Video quality → Connection
diagnostics** for live readings. **Copy without names** copies a snapshot
with numbered participants. A dash means the measurement is unavailable.

| Reading | What it measures |
| --- | --- |
| Captured | Frames the sender gets from the screen or camera. A still screen can supply very few. |
| Encoded | Frames the encoder produces, including repeats. The viewer gets the sender's recent sample with each full frame. |
| Delivered | Video frames handed to the player's output. This is the fallback label on browsers without playback counters. |
| Displayed | Frames the browser reports presenting. This can be lower than the delivered rate. |
| Host RTT and upload backlog | The round trip to the video host and the estimated delay while sending to it. |
| Playback delay | Estimated time from the sender's frame timestamp to video output on the viewer. |

For example, 60 encoded FPS and 10 captured FPS can mean that the sender
is repeating frames. If 60 frames arrive each second and the browser
displays 30, check the viewing device. If upload backlog grows during
motion, check the sender's connection and compare the host readings.

Voice over WebRTC shows packet loss, jitter and round-trip time when
available. If voice switches to the host, **voice relay** shows the
incoming audio rate and **host RTT** measures the round trip from your
device to the host. **Gaps** counts missing audio frames in the last sample.
These include frames skipped to keep playback live. **Jitter** measures how
unevenly the audio arrives. **Relay out** on your tile counts the single
upload to the host, even when several people listen.

### On the picture

Move the mouse over a picture (or tap it) to see its buttons: turn it by 90°,
full screen, and volume. They go away again after a moment.

- Click a picture to make it large, and click again to go back. Double-click
  for full screen.
- On the large picture, pinch with two fingers, or use the mouse wheel, to
  zoom in and out. Drag to move around. On a phone, double-tap zooms too.
- Zoom and turning are only for you; the others see no change.
- On a phone, the button with the round arrow, beside the camera button, flips between the front
  and back camera. The picture follows when you turn the phone, for you and
  for the others.

Lower settings apply during a share. If you raise the settings above
the original capture limits, Spot prompts you to stop and share again.

## Same Wi-Fi, no install

People on the host's network can also open the address shown under
**Invite people → Advanced** (the invite link itself when joining over the
internet is off; for example `http://192.168.1.50:7777`) in a web browser.
Browsers only allow the microphone, camera and screen sharing on secure
pages, so for calls from a browser use the `https://…:7443` address and accept the certificate
warning once (the certificate is made by the host's PC).

## Memory use

Measured on Windows 11:

| What | Memory |
| --- | --- |
| Console server, local network only (`spot-server.exe`) | about 12 MB |
| Server with internet joining on | about 35 to 40 MB |
| The window while open (Windows' WebView2) | about 400 MB more |

Closing the window while hosting ends the web view and gives that memory
back; the server keeps running in the tray. For the lowest use, run
`spot-server.exe --internet` and never open a window on the host.

## Console server

```
spot-server [--port 7777] [--https-port 7443 | --no-https] [--data ./data]
          [--max-upload-mb 25] [--ice url,url | --no-ice]
          [--internet [--no-browsers]]
```

`--internet` prints the invite link. On Windows it also lets people join in
a web browser; elsewhere that needs `cloudflared` installed. Only tested on Windows so far.

## Roles and safety

- Owner: everything. Admin: channels, bans, muting members for everyone
  in voice. Member: chat.
- Passwords are stored as Argon2id hashes. Sign-in attempts are rate
  limited.
- Uploaded files are served as downloads unless they are common image
  types, and never run in the page.
- Anyone with the current invite link can create an account, unless there is an
  invite password. The host checks it, so it holds for every way in. It is
  stored as an Argon2id hash, and wrong guesses are rate limited. If a link
  leaks, ban the unwanted accounts first, then click **New link**: every member
  can see the new link.
  Someone with the old link can still open the sign-in page, but cannot
  create an account.
- Changing your password signs out every other device at once.
- Each person can have at most 200 MB of uploaded files that are not yet
  in a message. Uploads that were never sent are deleted after 24 hours.
- Each joined server gets its own fixed local address in the program, so
  one server can never read your sign-in for another.
- Running `spot-server` on a machine with no screen: create the owner
  account from that machine itself, for example with
  `curl -X POST http://127.0.0.1:7777/api/register -H "Content-Type: application/json" -d "{\"name\":\"you\",\"password\":\"...\"}"`.

## Known limits

- The graphics card must be able to encode what you choose. If it is too
  slow, pictures are left out and Spot tells you. 4K at 60 FPS worked on a
  2025 laptop (Radeon 860M) in our test; 4K at 120 FPS did not. Many
  cameras give 30 FPS at most at their highest resolution.
- Video runs about 0.2 seconds behind voice on a good connection, and up
  to 10 or 30 seconds on a bad one, as chosen.
- Camera and screen sharing need the Spot program or a current browser
  (tested with Edge).
- A running screen share cannot go above the resolution and frame rate
  it was started with. Stop sharing and share again after raising them.
- Where the AI filter of Strong noise cancellation cannot run, the noise
  gate used instead can cut very quiet speech in a loud room, and needs a
  few seconds to learn a new noise. Use Standard then.
- "Mute for everyone" is kept in the server's memory only: restarting
  the server unmutes everybody.
- Volume above 100% needs the program's sound engine (Web Audio). If it
  cannot start, voices still play, at 100% at most.
- Some mobile browsers cannot share the screen. Joining in a browser was
  tested with Edge on Windows only, with the phone layout in its phone mode.
- In Safari on an iPhone or iPad the camera sends at most 1080p at 30 FPS,
  or 720p at 60. Every picture is a full copy there, and Safari closes a
  page that uses too much memory. This has not been tried on a real iPhone.
- In the Spot program, full screen fills the window below the title bar, so
  it can still be moved and closed. Maximize the window for the largest
  picture.
- iPhones have no real full screen for a page. There the picture fills the
  browser window instead.
- Automatic updates and the "Saved to Downloads" notes exist in the
  desktop program only. In a web browser, downloads go wherever the
  browser puts them.
- Removing an attachment before sending frees its space in the 200 MB
  allowance at once. An upload cancelled in its last moment ("finishing…")
  may still be stored, and then counts until the 24-hour clean-up.
- Without an invite password, anyone with the current invite link can sign up.
  Banned accounts do not count toward the 10,000-account
  limit.
- An error while you join a voice channel (for example sending too fast)
  cancels the join; click the channel again.
- If one uploaded file ends up attached to two messages, deleting either
  message deletes the file for both.

## Files and downloads

Attach files with the paperclip, by dragging them into the chat or by
pasting. Each file shows its upload progress and can be cancelled with
the **x**. A file can be at most 25 MB unless the host changed
`--max-upload-mb`. Folders cannot be attached.

Click a file in a message to download it. The desktop program saves it
in your Windows **Downloads** folder, under a new name if one with that
name is already there, and shows a note with a **Show in folder**
button. In a web browser the browser's own download bar is used.

## Where data lives

In the `data` folder next to the program: `ma.redb` (accounts,
channels, messages), `uploads/`, `internet.key`, and `webview/`
(the window's own sign-in cache). Copy the folder to back up or move a
server.

## Build from source

Needs Rust 1.91 or newer. On Windows also the MSVC build tools.

```
cargo build --release
```

This makes `spot-desktop.exe` (rename to `Spot.exe` to ship) and
`spot-server.exe` in `target/release`. For a server-only build, for example
on Linux:

```
cargo build --release --no-default-features --bin spot-server
```

If the project folder path is very long, Windows builds can fail with
`LNK1104`; set `CARGO_TARGET_DIR` to a short path.

The interface is plain HTML, CSS and JavaScript in `web/` and is built
into the program. `spot-server --web web` serves it from disk while you
edit. With Node.js installed, run `node --test "tests/*.test.cjs"`
to check the camera and screen sharing logic.
