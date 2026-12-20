<p align="center"><img src="assets/readme-banner.gif" alt="Spot" width="640"></p>

<p align="center"><b>Chat, voice, video and screen sharing for your friends, hosted on your own PC.</b><br>Free and open source.</p>

<p align="center"><a href="https://github.com/kumarjayaranga/Spot-Call/releases/latest/download/Spot.exe"><b>⬇ Download Spot for Windows</b></a> · <a href="docs/guide.md">Guide</a> · <a href="https://github.com/kumarjayaranga/Spot-Call/releases">What's new</a><br><sub>The green Code button gives only the source code.</sub></p>

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-features-phone.svg">
  <img src="assets/readme-features.svg" width="960" alt="Text channels, voice channels, video calls up to 4K at 60 FPS, screen sharing up to 4K at 120 FPS, joining in a browser, and hosted by you">
</picture>

## Start your server

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-steps-phone.svg">
  <img src="assets/readme-steps.svg" width="960" alt="1. Get Spot: open Spot.exe and click Install. 2. Start hosting and create the first account, which is yours. 3. Send the link; friends open it and join.">
</picture>

- Windows may warn that the program is not signed: choose **More info**, then **Run anyway**.
- If Windows Firewall asks, choose **Allow**.
- Closing the window keeps the server running in the system tray.

**Joining a friend?** Just open the link they sent you, then create an account.

## Keep strangers out

Anyone who has the link can create an account, unless you set a password for it. Click the link icon at the top left of your server:

| There you find | What it does |
| --- | --- |
| **New link** | Replaces the invite link. Old copies can no longer create accounts; your members stay. |
| **Password for the link** | New people need it too. **Generate** makes one up. |

Every member can see the link, so ban unwanted people before you make a new one.

## How friends reach you

<picture>
  <source media="(max-width: 600px)" srcset="assets/readme-connect-phone.svg">
  <img src="assets/readme-connect.svg" width="960" alt="Friends with Spot connect to your PC encrypted all the way, directly or through a relay that cannot read it. Friends in a browser connect through a free Cloudflare tunnel, and Cloudflare could read what they send and receive.">
</picture>

Friends who join in a browser go through Cloudflare, which could read what they send and receive, including their password for your server. Friends who use Spot do not.

Nobody needs an account with Cloudflare or any other company, only one on your server. To stay on your own Wi-Fi, untick **Friends can join over the internet** before you host. [More about this](docs/guide.md#how-joining-over-the-internet-works)

In a direct voice call the others can see your IP address; **Settings → Voice → Hide my IP in calls** sends your voice through the host instead.

## Picture quality

Everyone gets the resolution and frame rate you choose. You also choose what happens on a slow connection:

| Delay | The picture |
| --- | --- |
| No delay | stays live, gets less sharp |
| Up to 10 seconds (default) | stays sharp, arrives later |
| Up to 30 seconds | the same, with more room for a bad connection |

The host passes every picture on to each viewer, so the host needs the fastest upload.

## Good to know

- Spot updates itself when you click **Update now**, or automatically if you turn that on.
- On an iPhone or iPad the camera sends at most 1080p at 30 FPS, or 720p at 60. This has not been tried on a real iPhone yet.
- A server without a window needs about 12 MB of memory, or 35 to 40 MB with internet joining on.

More in the [guide](docs/guide.md): [voice settings](docs/guide.md#voice-settings), [console server](docs/guide.md#console-server), [roles and safety](docs/guide.md#roles-and-safety), [known limits](docs/guide.md#known-limits), [where data lives](docs/guide.md#where-data-lives).

## Build it yourself

Needs Rust 1.91 or newer, and on Windows the MSVC build tools.

```
cargo build --release
```

[More about building](docs/guide.md#build-from-source) · MIT licence, see [LICENSE](LICENSE)
