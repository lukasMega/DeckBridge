---
sidebar_label: VirusTotal comparison
title: VirusTotal PoC comparison
slug: /virustotal
description: Isolated scanner results before DeckBridge release 0.27.2.
---

# VirusTotal PoC comparison

Release candidate: `deckbridge-v0.27.2`.
These isolated samples were scanned before release.
They are not DeckBridge release downloads.
Detection scores can change over time.
Samples uploaded to VirusTotal are public.

## Windows x64

Scanned: 2026-12-22T13:00:09.503Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c.exe | `f55e83b517a6b955efd1090f4df65903dccde82c909a81af8b0d50420ead2de4` | 0/70 | None | [report](https://www.virustotal.com/gui/file/f55e83b517a6b955efd1090f4df65903dccde82c909a81af8b0d50420ead2de4) |
| hello-native.dll | `f5ec2649093772e1ae4291d16829b8a966be2d6029a7c34032c9bfb843339eae` | 1/70 | Cynet: Malicious (score: 100) | [report](https://www.virustotal.com/gui/file/f5ec2649093772e1ae4291d16829b8a966be2d6029a7c34032c9bfb843339eae) |
| hello-tauri-setup.exe | `4df6cfceaebd1cb4b9ab745b72fa5f8287fa97dcb92f72139b4b3a3dad1659c7` | 2/70 | APEX: Malicious; Cylance: Unsafe | [report](https://www.virustotal.com/gui/file/4df6cfceaebd1cb4b9ab745b72fa5f8287fa97dcb92f72139b4b3a3dad1659c7) |
| hello-tauri.exe | `fd05fc0d1dd90b8e1ddce3305f6f71ae090c7720fd05ae96634cbf02717f252b` | 0/68 | None | [report](https://www.virustotal.com/gui/file/fd05fc0d1dd90b8e1ddce3305f6f71ae090c7720fd05ae96634cbf02717f252b) |
| hello-tray.exe | `f923e1cb3b5064f61b1f3d5ab2959fc70571d16054f1f640b21390e41ab5df00` | 3/70 | Microsoft: Trojan:Win32/Wacatac.B!ml; DeepInstinct: MALICIOUS; APEX: Malicious | [report](https://www.virustotal.com/gui/file/f923e1cb3b5064f61b1f3d5ab2959fc70571d16054f1f640b21390e41ab5df00) |
| hello-txiki-library.exe | `680fd9c1edc5f24aaf48972fd72ee056f760ba3899bb66a91232207b90b67854` | 3/69 | Bkav: W32.Malware.140FEFE3; CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!7AC7C4BE223C | [report](https://www.virustotal.com/gui/file/680fd9c1edc5f24aaf48972fd72ee056f760ba3899bb66a91232207b90b67854) |
| hello-txiki.exe | `41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b` | 3/70 | Bkav: W32.Malware.17D7AA82; CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!AD1C6C90FD6B | [report](https://www.virustotal.com/gui/file/41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b) |
| tjs.exe | `a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376` | 0/69 | None | [report](https://www.virustotal.com/gui/file/a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376) |

## macOS arm64

Scanned: 2026-12-22T13:00:09.505Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c | `ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120` | 0/64 | None | [report](https://www.virustotal.com/gui/file/ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120) |
| hello-tauri | `94ab2a92c04ebf4af6f1ea82dc92b51afcb1d6e52d8f7212ffc81cd9e80cc8f8` | 0/52 | None | [report](https://www.virustotal.com/gui/file/94ab2a92c04ebf4af6f1ea82dc92b51afcb1d6e52d8f7212ffc81cd9e80cc8f8) |
| hello-tauri.dmg | `b692a8242a5be9fffe50f200c90020da0f7e56d05d4ea12cc2cf261a106dae26` | 0/62 | None | [report](https://www.virustotal.com/gui/file/b692a8242a5be9fffe50f200c90020da0f7e56d05d4ea12cc2cf261a106dae26) |
| hello-txiki | `c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870` | 0/64 | None | [report](https://www.virustotal.com/gui/file/c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870) |
| hello-txiki-library | `021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d` | 0/63 | None | [report](https://www.virustotal.com/gui/file/021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d) |
| libhello-native.dylib | `ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e` | 0/64 | None | [report](https://www.virustotal.com/gui/file/ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e) |
| tjs | `3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec` | 0/64 | None | [report](https://www.virustotal.com/gui/file/3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec) |

See [PoC source](https://github.com/lukasMega/DeckBridge/tree/main/.github/virustotal-poc).
See [0.17.0 release investigation](./virustotal-v0.17.0.md).
Few detections alone cannot establish safety or malware.
