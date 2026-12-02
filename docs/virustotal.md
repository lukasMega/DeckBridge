---
sidebar_label: VirusTotal comparison
title: VirusTotal PoC comparison
slug: /virustotal
description: Isolated scanner results before DeckBridge release 0.26.6.
---

# VirusTotal PoC comparison

Release candidate: `deckbridge-v0.26.6`.
These isolated samples were scanned before release.
They are not DeckBridge release downloads.
Detection scores can change over time.
Samples uploaded to VirusTotal are public.

## Windows x64

Scanned: 2026-12-02T15:10:01.725Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c.exe | `7d80efb015352f47a92e79b62473530f4cf0f4c4c017bdaea3bb5b43e4da0fc2` | 1/69 | APEX: Malicious | [report](https://www.virustotal.com/gui/file/7d80efb015352f47a92e79b62473530f4cf0f4c4c017bdaea3bb5b43e4da0fc2) |
| hello-native.dll | `8af41a090007a3210e8a4a07e15bd8344290e73db04a76359661e924f12958c7` | 1/69 | Cynet: Malicious (score: 100) | [report](https://www.virustotal.com/gui/file/8af41a090007a3210e8a4a07e15bd8344290e73db04a76359661e924f12958c7) |
| hello-tauri-setup.exe | `b23a91fcc5936fe000df479b2e7c5e4c6c4daaa398a145807f83c4d325148449` | 2/66 | Cylance: Unsafe; APEX: Malicious | [report](https://www.virustotal.com/gui/file/b23a91fcc5936fe000df479b2e7c5e4c6c4daaa398a145807f83c4d325148449) |
| hello-tauri.exe | `ec2122733c6706721ffccbf63a60736a2e3f0202c325c5c087dbf3d68ec8a6ac` | 0/68 | None | [report](https://www.virustotal.com/gui/file/ec2122733c6706721ffccbf63a60736a2e3f0202c325c5c087dbf3d68ec8a6ac) |
| hello-tray.exe | `9e43ac2cd6fbec099da3162e7c39aa976c76b8652e31ee88851d739195fefb8c` | 3/69 | Symantec: ML.Attribute.HighConfidence; DeepInstinct: MALICIOUS; APEX: Malicious | [report](https://www.virustotal.com/gui/file/9e43ac2cd6fbec099da3162e7c39aa976c76b8652e31ee88851d739195fefb8c) |
| hello-txiki-library.exe | `85ac999918ea3cff42a8de166427734c277fe1f567740e0c3dc075aeba7d45f8` | 3/67 | Bkav: W32.Malware.32E22588; CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!64C1555834AD | [report](https://www.virustotal.com/gui/file/85ac999918ea3cff42a8de166427734c277fe1f567740e0c3dc075aeba7d45f8) |
| hello-txiki.exe | `41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b` | 2/68 | CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!AD1C6C90FD6B | [report](https://www.virustotal.com/gui/file/41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b) |
| tjs.exe | `a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376` | 0/69 | None | [report](https://www.virustotal.com/gui/file/a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376) |

## macOS arm64

Scanned: 2026-12-02T15:10:01.730Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c | `ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120` | 0/63 | None | [report](https://www.virustotal.com/gui/file/ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120) |
| hello-tauri | `7de0fb43fd5597d183863615350581806e96cdb3800d4dc34ab84738d7ff5cf4` | 1/63 | Microsoft: Trojan:Script/Wacatac.C!ml | [report](https://www.virustotal.com/gui/file/7de0fb43fd5597d183863615350581806e96cdb3800d4dc34ab84738d7ff5cf4) |
| hello-tauri.dmg | `31c84f4b3fd43fe96e9a46c0609f6d47fa3c38aa259deee5bad4edd2be2910ef` | 0/61 | None | [report](https://www.virustotal.com/gui/file/31c84f4b3fd43fe96e9a46c0609f6d47fa3c38aa259deee5bad4edd2be2910ef) |
| hello-txiki | `c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870` | 0/62 | None | [report](https://www.virustotal.com/gui/file/c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870) |
| hello-txiki-library | `021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d` | 0/63 | None | [report](https://www.virustotal.com/gui/file/021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d) |
| libhello-native.dylib | `ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e` | 0/63 | None | [report](https://www.virustotal.com/gui/file/ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e) |
| tjs | `3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec` | 0/63 | None | [report](https://www.virustotal.com/gui/file/3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec) |

See [PoC source](https://github.com/lukasMega/DeckBridge/tree/main/.github/virustotal-poc).
See [0.17.0 release investigation](./virustotal-v0.17.0.md).
Few detections alone cannot establish safety or malware.
