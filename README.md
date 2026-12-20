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
- **Camera up to 4K at 60 FPS and screen sharing with Source quality**
  or fixed presets up to 4K at 120 FPS.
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

The link opens a page that joins Spot straight away, or downloads Spot
first for friends who do not have it. After they click **Install**, Spot
asks them once whether to join that server (the page puts the invite on
the clipboard). The invite code is the part after `#`, which browsers
never send to the web server. It never changes, so friends only need it
once. Closing the
window keeps the server running in the system tray; use the tray icon to
open it again or to quit.

## Join a server

Open the invite link and follow the page. Or, with Spot already installed:

1. Paste the invite link or code into **Join a server** and click **Join**.
2. Create an account. Anyone who has the invite code can create one.

Servers you joined stay in the **Recent** list.

## How joining over the internet works

A PC behind a home router cannot be reached from outside, so the host
makes an outgoing connection instead. Spot uses the open-source
[iroh](https://github.com/n0-computer/iroh) library for this:

- The invite code is the host's public key. The matching private key is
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

Untick **Friends can join over the internet** before hosting to keep the
server on your own network only.

**Voice over the internet:** voice audio, camera video and screen
sharing go directly between members (WebRTC) when their routers allow
it, using a public STUN server to find a path. When they do not, the call
goes through a relay built into the host's Spot, for everyone who joined
with the invite code. You can add servers of your own with `--ice`.

**Hide my IP in calls:** in a direct call, the people you talk to can see
your IP address. Turn on **Settings → Voice → Hide my IP in calls** to
send your calls only through the host's relay. Spot then never falls back
to a direct connection.

- It hides your address from the other members, not from the host. The
  host's own address is not hidden from people with the invite code.
- It is off at first, and set for each server separately.
- It needs the invite code, on both sides: someone who joined by address
  on the same Wi-Fi cannot use it, and cannot hear a person who does.
- Calls can lag more, and use more of the host's upload.

Video uses far more upload than voice: your camera and screen are sent
to each person in the call separately, so with four others a 720p camera
needs about 10 Mbit/s of upload. Lower the quality in Settings if the
picture stutters. Video follows the same direct connections as voice, so
it works where voice works.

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

To share at the original size and frame rate, choose **Settings → Screen
share → Resolution → Source quality** before you start sharing. You can
also use the **Video quality** menu during a call. If you started with a
fixed preset, stop and share again to lift the original capture limits.

**Source quality** asks the browser for the full screen or window at its
highest available frame rate. Spot disables the manual FPS selector and
removes its fixed frame-rate limit. Choosing a fixed resolution again
restores your previous FPS choice. Each viewer gets a separate stream.
Source quality allows more upload per viewer for detailed or fast-moving
content, with a bitrate ceiling that scales with the capture up to 200 Mbit/s.

Your screen tile shows the capture size and measured FPS when available.
On a viewer's screen tile, the numbers show the video decoded on that device.
Turn on **Settings → Video → Show call stats** to compare the streams you
send to different viewers. Still content can produce fewer frames.
WebRTC compresses the video, and the capture device, encoder, network and
viewer can all limit the result. Source quality cannot guarantee a
pixel-perfect copy or identical FPS.

For fixed presets, choose resolution and frame rate separately.

| | Resolution | Frame rate |
| --- | --- | --- |
| Camera | 360p, 480p, 720p, 1080p, 1440p, 4K | 15, 30, 60 FPS |
| Screen share | 720p, 1080p, 1440p, 4K | 15, 30, 60, 120 FPS |

The fixed presets allow about 2.5 Mbit/s for a
720p camera at 30 FPS, 4 Mbit/s for a 1080p screen at 30 FPS, 12 Mbit/s
for 1440p at 60 FPS and up to 40 Mbit/s for 4K at 120 FPS, for each
person in the call.

Lower settings apply during a share. If you raise the settings above
the original capture limits, Spot prompts you to stop and share again.

## Same Wi-Fi, no install

People on the host's network can also open the address shown under the
invite code (for example `http://192.168.1.50:7777`) in a web browser.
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
          [--max-upload-mb 25] [--ice url,url | --no-ice] [--internet]
```

`--internet` prints the invite code. Only tested on Windows so far.

## Roles and safety

- Owner: everything. Admin: channels, bans, muting members for everyone
  in voice. Member: chat.
- Passwords are stored as Argon2id hashes. Sign-in attempts are rate
  limited.
- Uploaded files are served as downloads unless they are common image
  types, and never run in the page.
- Anyone with the invite code can create an account. If a code leaks,
  ban the unwanted accounts; to change the code, stop the server, delete
  `data/internet.key` and start again (everyone then needs the new code).
- Changing your password signs out every other device at once.
- Each person can have at most 200 MB of uploaded files that are not yet
  in a message. Uploads that were never sent are deleted after 24 hours.
- Each joined server gets its own fixed local address in the program, so
  one server can never read your sign-in for another.
- Running `spot-server` on a machine with no screen: create the owner
  account from that machine itself, for example with
  `curl -X POST http://127.0.0.1:7777/api/register -H "Content-Type: application/json" -d "{\"name\":\"you\",\"password\":\"...\"}"`.

## Known limits

- 4K and 120 FPS are requests, not promises. How much is really captured
  and sent depends on the web view, the graphics card's video encoder,
  the screen and the upload; we have not measured 4K at 120 FPS end to
  end. Many cameras give 30 FPS at most at their highest resolution.
- Every picture is sent to each person separately, so a 4K screen share
  to four people can need more than 100 Mbit/s of upload.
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
- Automatic updates and the "Saved to Downloads" notes exist in the
  desktop program only. In a web browser, downloads go wherever the
  browser puts them.
- Removing an attachment before sending frees its space in the 200 MB
  allowance at once. An upload cancelled in its last moment ("finishing…")
  may still be stored, and then counts until the 24-hour clean-up.
- Anyone with the invite code can sign up, and there is no switch yet to
  close sign-up. Banned accounts do not count toward the 10,000-account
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
edit. With Node.js installed, run `node --test tests/screen-share.test.cjs`
to check the screen sharing logic.

## Licence

MIT. See `LICENSE`.
