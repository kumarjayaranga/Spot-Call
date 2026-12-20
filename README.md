<p align="center"><img src="assets/readme-banner.gif" alt="Spot" width="640"></p>

<p align="center"><a href="https://github.com/kumarjayaranga/Spot-Call/releases/latest/download/Spot.exe"><b>⬇ Download Spot for Windows</b></a><br><sub>Run <code>Spot.exe</code> and click <b>Install</b>. The green Code → Download ZIP button gives only the source code.</sub></p>

# Spot

A small, open-source community chat program. One person hosts the server
on their own PC; friends join it from any network with an invite code.
Text channels, file sharing, replies, mentions and voice channels with
video calls and screen sharing.

No company runs your server. Your messages and files stay in a folder on
the host's PC.

## What it does

- **Text channels** with replies, mentions, editing and file sharing.
  Uploads show their progress and can be cancelled.
- **Voice channels** with video calls and screen sharing.
- **Noise cancellation and voice enhance.** Noise cancellation can be
  Off, Standard or Strong; voice enhance removes rumble, adds clarity
  and evens out loud and quiet speech. See [Voice settings](#voice-settings).
- **A volume for each person**, from 0 to 300%, and **Mute for me**.
  Admins can also mute someone for everyone.
- **Camera up to 4K at 60 FPS and screen sharing up to 4K at 120 FPS**,
  sent at exactly the size and frame rate you choose. You also choose what
  a slow connection does: add up to 10 or 30 seconds of delay, or stay live
  with a less sharp picture.
- **Pictures you can zoom, turn and show in full screen**, and a phone
  layout with a button to flip the camera.
- **An invite link with an optional password.**
- **Updates from inside the program**, on request or automatically.
- **A settings window** with sections for your account, voice, video,
  screen share, notifications, appearance, updates and about.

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
  also ends in a part that new people need to create an account. The matching private key is
  the file `data/internet.key`. Keep it private; back it up with the rest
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

- **Noise cancellation.** *Standard* uses the noise suppression built
  into the web view, which removes steady noise such as fans. *Strong*
  adds Spot's own noise gate on top: it learns how loud the room is and
  turns the microphone down between your words, which hides quiet room
  noise in the gaps. Anything about as loud as your voice, such as hard
  typing close to the microphone, still gets through. It opens within
  a few milliseconds and waits a moment before closing, so words are
  not cut. *Off* sends the microphone as it is.
- **Voice enhance** (on by default) removes low rumble and hum, adds a
  little clarity, and evens out loud and quiet speech, with a limiter so
  the result does not clip.
- **Echo cancellation** and **Automatic volume** are the web view's own.
- **Check your microphone** shows a live level bar. Outside a call
  nobody hears the test; in a call the bar shows what the others get.

All of these apply at once, also in the middle of a call. Strong noise
cancellation and voice enhance run on your own PC and use a little
processor time. They are simple signal processing, not an AI noise
remover: Strong makes the gaps between words quiet, it cannot remove
noise from under your voice.

**Other people's volume.** Click a person in a voice channel, or the
**…** button on their tile in the call, to set their volume from 0 to
300% or to **Mute for me**. Both are remembered on this device for each
person. Above 100% a limiter keeps loud voices from crackling.

**Mute for everyone.** Owners and admins see one more switch there. It
mutes that person for the whole server until an admin turns it off:
their microphone and shared computer sound are not sent, they cannot
unmute themselves, and every other member's program also silences them.
Admins can mute members; only the owner can mute an admin. The server
remembers who is muted until it is restarted.

## Video and screen share quality

Everyone in the call gets exactly the resolution and frame rate you
choose. What a slow connection does to it is your choice, under **Delay**
in Settings → Video, or in the **Video quality** menu in the call:

| Delay | On a slow connection |
| --- | --- |
| No delay | The picture stays live (0.3 to 1.2 seconds behind on slow connections in our tests, with a rare peak of a few seconds) and gets less sharp. When that is not enough, some pictures are left out. |
| Up to 10 seconds (the default) | Every picture stays sharp and arrives later, at most 10 seconds. |
| Up to 30 seconds | The same, at most 30 seconds. |

The choice is made by the person who sends, for everyone who watches. With
No delay, one viewer on a slow connection makes the picture less sharp for
all of them. More about the other two:

- Your PC encodes each picture once, with a fixed sharpness, and uses as
  much bandwidth as that takes. A still screen needs next to nothing, a
  fast game at 1440p tens of Mbit/s, 4K at 60 FPS up to about 100.
- Nothing is dropped when the network is slow. The picture arrives later
  instead, and the tile shows how far behind it is once that is more than
  a second. Voice stays live.
- Someone further behind than that jumps forward to the present, and
  both of you get a note. Then the connection is too slow for the chosen
  quality, and a lower setting or No delay fits better.

You send your picture once, to the host, and the host passes it on to
every viewer. So the host needs the fastest upload: the bandwidth of the
picture times the number of people on other networks who watch. Only
people with the call view open get the picture.

When two PCs cannot connect directly and everything takes a public relay
(about 100 KB/s in our test), there is far too little room for sharp video.

| | Resolution | Frame rate |
| --- | --- | --- |
| Camera | 360p, 480p, 720p, 1080p, 1440p, 4K | 15, 30, 60 FPS |
| Screen share | 720p, 1080p, 1440p, 4K | 15, 30, 60, 120 FPS |

Spot never enlarges a picture: a 1080p screen is sent as 1080p with 4K
chosen, and a camera that cannot reach the chosen setting sends its best.
**Source quality** sends the full screen or window at its own frame rate.
Turn on **Settings → Video → Show call stats** to see the size, frames per
second, bandwidth and delay on every tile.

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
- Strong noise cancellation can cut very quiet speech when the room is
  loud, above all when you talk for more than ten seconds without a
  pause. Use Standard then. When the noise in the room changes (a fan
  starts), it needs a few seconds to learn it and lets it through until
  then, as it does in the first second of a call. It was tuned with
  made-up test sounds, not yet with recordings of real rooms.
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

## Licence

MIT. See `LICENSE`.
