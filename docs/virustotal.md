---
sidebar_label: VirusTotal comparison
title: VirusTotal PoC comparison
slug: /virustotal
description: Isolated scanner results before DeckBridge release 0.27.0.
---

# VirusTotal PoC comparison

Release candidate: `deckbridge-v0.27.0`.
These isolated samples were scanned before release.
They are not DeckBridge release downloads.
Detection scores can change over time.
Samples uploaded to VirusTotal are public.

## Windows x64

Scanned: 2026-12-12T16:32:15.063Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c.exe | `8191482144701e926a5f59244c31e92ad2df09c85c71af62e50385f1ac58d392` | 1/69 | APEX: Malicious | [report](https://www.virustotal.com/gui/file/8191482144701e926a5f59244c31e92ad2df09c85c71af62e50385f1ac58d392) |
| hello-native.dll | `37e397b7effb848a2605cc586f44f44b0b2f15653897f5cf546f9282af9bbf1c` | 1/69 | Cynet: Malicious (score: 100) | [report](https://www.virustotal.com/gui/file/37e397b7effb848a2605cc586f44f44b0b2f15653897f5cf546f9282af9bbf1c) |
| hello-tauri-setup.exe | `a667a6377498c96c3f1fce7524a3a5abce380782b5f670ff340ae0755344dc60` | 3/68 | Cylance: Unsafe; Sophos: Generic ML PUA (PUA); APEX: Malicious | [report](https://www.virustotal.com/gui/file/a667a6377498c96c3f1fce7524a3a5abce380782b5f670ff340ae0755344dc60) |
| hello-tauri.exe | `74dfdfe965565970f7c9b10d25f97abea7c7a84af217bba3b4d036df752c7515` | 0/69 | None | [report](https://www.virustotal.com/gui/file/74dfdfe965565970f7c9b10d25f97abea7c7a84af217bba3b4d036df752c7515) |
| hello-tray.exe | `788e3455444214746aaef800ef1d3c12a9194054c6056b482770ed81e67de2cd` | 3/69 | Symantec: ML.Attribute.HighConfidence; APEX: Malicious; DeepInstinct: MALICIOUS | [report](https://www.virustotal.com/gui/file/788e3455444214746aaef800ef1d3c12a9194054c6056b482770ed81e67de2cd) |
| hello-txiki-library.exe | `d06a20f26e08256474bd341afe3247e7a5ed9e0f691f5f3f9997b464aceb08f1` | 1/69 | CrowdStrike: win/malicious_confidence_60% (D) | [report](https://www.virustotal.com/gui/file/d06a20f26e08256474bd341afe3247e7a5ed9e0f691f5f3f9997b464aceb08f1) |
| hello-txiki.exe | `41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b` | 2/69 | CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!AD1C6C90FD6B | [report](https://www.virustotal.com/gui/file/41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b) |
| tjs.exe | `a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376` | 0/69 | None | [report](https://www.virustotal.com/gui/file/a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376) |

## macOS arm64

Scanned: 2026-12-12T16:32:15.064Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c | `ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120` | 0/63 | None | [report](https://www.virustotal.com/gui/file/ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120) |
| hello-tauri | `94ab2a92c04ebf4af6f1ea82dc92b51afcb1d6e52d8f7212ffc81cd9e80cc8f8` | 0/62 | None | [report](https://www.virustotal.com/gui/file/94ab2a92c04ebf4af6f1ea82dc92b51afcb1d6e52d8f7212ffc81cd9e80cc8f8) |
| hello-tauri.dmg | `f1169f7fc15202e339588766b590f184f07c67ce4ad9a023ea0311391e4f2d55` | 1/61 | Microsoft: Trojan:Script/Wacatac.B!ml | [report](https://www.virustotal.com/gui/file/f1169f7fc15202e339588766b590f184f07c67ce4ad9a023ea0311391e4f2d55) |
| hello-txiki | `c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870` | 0/63 | None | [report](https://www.virustotal.com/gui/file/c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870) |
| hello-txiki-library | `021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d` | 0/63 | None | [report](https://www.virustotal.com/gui/file/021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d) |
| libhello-native.dylib | `ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e` | 0/63 | None | [report](https://www.virustotal.com/gui/file/ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e) |
| tjs | `3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec` | 0/63 | None | [report](https://www.virustotal.com/gui/file/3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec) |

See [PoC source](https://github.com/lukasMega/DeckBridge/tree/main/.github/virustotal-poc).
See [0.17.0 release investigation](./virustotal-v0.17.0.md).
Few detections alone cannot establish safety or malware.
