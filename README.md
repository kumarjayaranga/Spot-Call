<p align="center"><img src="assets/readme-banner.gif" alt="Spot" width="640"></p>

<p align="center"><a href="https://github.com/kumarjayaranga/Spot-Call/releases/latest/download/Spot.exe"><b>⬇ Download Spot for Windows</b></a><br><sub>Run <code>Spot.exe</code> and click <b>Install</b>. The green Code → Download ZIP button gives only the source code.</sub></p>

# Spot

A small, open-source community chat program. One person hosts the server
on their own PC; friends join it from any network with an invite code.
Text channels, file sharing, replies, mentions and voice channels with
video calls and screen sharing. Voice, video and screen share quality
can be chosen in Settings.

No company runs your server. Your messages and files stay in a folder on
the host's PC.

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

**Updating:** quit the running copy first (tray icon, right-click, **Quit**),
then open the new `Spot.exe` and click **Install**. Your server,
accounts, messages and invite code stay the same. If you used the program
without installing it, Install moves its data into the install folder.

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
4. Click **Copy invite code** and send the code to your friends.

The invite code never changes, so friends only need it once. Closing the
window keeps the server running in the system tray; use the tray icon to
open it again or to quit.

## Join a server

1. Install Spot.
2. Paste the invite code into **Join a server** and click **Join**.
3. Create an account. Anyone who has the invite code can create one.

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
sharing go directly between members (WebRTC), using a public STUN
server to find a path. This works on most home connections but can fail
between some pairs, mainly on mobile broadband. Text and files are not
affected. Reliable voice everywhere needs a TURN relay, which this
version does not include; you can pass your own with `--ice`.

Video uses far more upload than voice: your camera and screen are sent
to each person in the call separately, so with four others a 720p camera
needs about 10 Mbit/s of upload. Lower the quality in Settings if the
picture stutters. Video follows the same direct connections as voice, so
it works where voice works.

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

- Owner: everything. Admin: channels, bans. Member: chat.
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

- Removing an attachment before sending does not free its space in the
  200 MB allowance until the 24-hour clean-up.
- Anyone with the invite code can sign up, and there is no switch yet to
  close sign-up. Banned accounts do not count toward the 10,000-account
  limit.
- An error while you join a voice channel (for example sending too fast)
  cancels the join; click the channel again.
- If one uploaded file ends up attached to two messages, deleting either
  message deletes the file for both.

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
edit.

## Licence

MIT. See `LICENSE`.
