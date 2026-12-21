---
sidebar_label: VirusTotal comparison
title: VirusTotal PoC comparison
slug: /virustotal
description: Isolated scanner results before DeckBridge release 0.27.1.
---

# VirusTotal PoC comparison

Release candidate: `deckbridge-v0.27.1`.
These isolated samples were scanned before release.
They are not DeckBridge release downloads.
Detection scores can change over time.
Samples uploaded to VirusTotal are public.

## Windows x64

Scanned: 2026-12-21T12:44:47.061Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c.exe | `90f2b017c8443bc48793afc4cbc5b9ce2032c55652c2f731e902c766b2d8aba9` | 0/69 | None | [report](https://www.virustotal.com/gui/file/90f2b017c8443bc48793afc4cbc5b9ce2032c55652c2f731e902c766b2d8aba9) |
| hello-native.dll | `22807049de4f8b3d2b1be5d269042b7479a3b640b16523257e9df1faef654515` | 1/69 | Cynet: Malicious (score: 100) | [report](https://www.virustotal.com/gui/file/22807049de4f8b3d2b1be5d269042b7479a3b640b16523257e9df1faef654515) |
| hello-tauri-setup.exe | `3ea49bc8818145d076f0ddda82d1fb0b4f3bfca3d49a816245cdd72c15d93825` | 2/69 | Cylance: Unsafe; APEX: Malicious | [report](https://www.virustotal.com/gui/file/3ea49bc8818145d076f0ddda82d1fb0b4f3bfca3d49a816245cdd72c15d93825) |
| hello-tauri.exe | `1548b794cac3b1f65c8fe3d09fe12ac16ac3cd360cd9392ad64a02d7ac55a434` | 0/69 | None | [report](https://www.virustotal.com/gui/file/1548b794cac3b1f65c8fe3d09fe12ac16ac3cd360cd9392ad64a02d7ac55a434) |
| hello-tray.exe | `9a258bbc992f145c3254846680a5fcf7c98ad34c9f6d307d110e687733eb2e35` | 2/68 | APEX: Malicious; DeepInstinct: MALICIOUS | [report](https://www.virustotal.com/gui/file/9a258bbc992f145c3254846680a5fcf7c98ad34c9f6d307d110e687733eb2e35) |
| hello-txiki-library.exe | `f915a29e0dda6add50d7ef85af993007ee20aa87827511539e2019b63930d587` | 2/68 | CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!C8C4583D5CF7 | [report](https://www.virustotal.com/gui/file/f915a29e0dda6add50d7ef85af993007ee20aa87827511539e2019b63930d587) |
| hello-txiki.exe | `41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b` | 2/67 | CrowdStrike: win/malicious_confidence_60% (D); McAfeeD: Real Protect-LS!AD1C6C90FD6B | [report](https://www.virustotal.com/gui/file/41f72b3c894bce7cea0ba572cd27469c8cab2ba40b36ed75ae89d8e1fd44b70b) |
| tjs.exe | `a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376` | 0/69 | None | [report](https://www.virustotal.com/gui/file/a6d4e25aafcce619b8a48e424c4086cd3f363c8e792a6635691142baa35d2376) |

## macOS arm64

Scanned: 2026-12-21T12:44:47.062Z.

| Sample | SHA-256 | Detections | Vendor labels | VirusTotal |
| --- | --- | --- | --- | --- |
| hello-c | `ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120` | 0/63 | None | [report](https://www.virustotal.com/gui/file/ef7961cec69676e69cb1337d85e6c7d69430924e9c685d2b7e6b7d132b300120) |
| hello-tauri | `94ab2a92c04ebf4af6f1ea82dc92b51afcb1d6e52d8f7212ffc81cd9e80cc8f8` | 0/63 | None | [report](https://www.virustotal.com/gui/file/94ab2a92c04ebf4af6f1ea82dc92b51afcb1d6e52d8f7212ffc81cd9e80cc8f8) |
| hello-tauri.dmg | `60c066031ae1ffad6e28f0b3687d3e9f897f672428a0eacc3636cbc32847a329` | 0/61 | None | [report](https://www.virustotal.com/gui/file/60c066031ae1ffad6e28f0b3687d3e9f897f672428a0eacc3636cbc32847a329) |
| hello-txiki | `c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870` | 0/63 | None | [report](https://www.virustotal.com/gui/file/c2ea26ff2f556ad0ed2c8434b37f13317be98fe444b82710f72719f4fed1e870) |
| hello-txiki-library | `021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d` | 0/61 | None | [report](https://www.virustotal.com/gui/file/021b70f64534b4816de70ed81c052f9f23afec85402bcd7f8104ed8ec6052e3d) |
| libhello-native.dylib | `ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e` | 0/63 | None | [report](https://www.virustotal.com/gui/file/ae504ecc69c07e9d1442f1d81846dcf8ba1a00216f5eeca8c204d2d8abcbb60e) |
| tjs | `3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec` | 0/63 | None | [report](https://www.virustotal.com/gui/file/3cfafce692abb5845d26ba3fe9ab494299857c5d396000041bb9341515b517ec) |

See [PoC source](https://github.com/lukasMega/DeckBridge/tree/main/.github/virustotal-poc).
See [0.17.0 release investigation](./virustotal-v0.17.0.md).
Few detections alone cannot establish safety or malware.
