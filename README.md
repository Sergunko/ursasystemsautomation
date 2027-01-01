# Ursa Systems Automation

[![Ursa Systems Automation](assets/og-workbench-17.png)](https://ursasystemsautomation.com/)

**A free browser PLC emulator and ladder logic simulator for VFD and controls troubleshooting practice.** Write ladder logic, probe circuits with virtual meters, practice lockout steps and find real plant-floor faults. Nothing to install, no login.

**[Open the labs](https://ursasystemsautomation.com/lab/)** or **[take a 60-second fault call on your phone](https://ursasystemsautomation.com/call/)**

## Quick launch

| Page | What's there |
| --- | --- |
| [Home](https://ursasystemsautomation.com/) | Overview and controls interview questions |
| [Phone Fault Calls](https://ursasystemsautomation.com/call/) | 10 phone fault calls, 60 seconds each: pick test points, avoid the hazard, call the fault |
| [The Ursa 40](https://ursasystemsautomation.com/ursa40/) | Roadmap of 40 classic controls faults, 22 linked to live practice |
| [Ursa 40 Practice Summary](https://ursasystemsautomation.com/ursa40/summary/) | Printable practice summary |
| [UrsaLadder Workbench](https://ursasystemsautomation.com/lab/) | 17 PLC, VFD and wiring labs in 5 industry tracks |
| [Data Center Architecture](https://ursasystemsautomation.com/arch/) | 3 scenarios: 2N power, chilled water, and BMS/EPMS networks |
| [Field Calculators](https://ursasystemsautomation.com/tools) | Offline-ready 4–20 mA scaling, VFD speed/slip/DC bus and IPv4 subnet tools |
| [Field Guides](https://ursasystemsautomation.com/guides/) | 6 field guides: VFD/LOTO, IEEE 43 / 4–20 mA, Dual-Channel Safety, Industrial Laser Marking, CRAH Failover, VFD Reversal |
| [Bench](https://ursasystemsautomation.com/bench/) | Published test methodology |
| [Teams](https://ursasystemsautomation.com/teams) | Hiring and classroom pilots |
| [Partners](https://ursasystemsautomation.com/partners) | Hardware reviews and media kit |
| [About](https://ursasystemsautomation.com/about/) | About Ursa Systems Automation |
| [Changelog](https://ursasystemsautomation.com/changelog/) | Site and lab updates |
| [Privacy](https://ursasystemsautomation.com/privacy/) | Privacy policy |
| [llms-full.txt](https://ursasystemsautomation.com/llms-full.txt) | Full plain-text site reference for AI assistants |
| [YouTube: @UrsaSys](https://www.youtube.com/@UrsaSys) | Video channel |

## Start with a fault

| Symptom | Lab |
| --- | --- |
| VFD shows 60 Hz, but the motor isn't turning | [/vfd](https://ursasystemsautomation.com/vfd/) |
| E-Stop won't reset: dual-channel discrepancy | [/estop](https://ursasystemsautomation.com/estop/) |
| Suspected wet motor windings behind a VFD | [/irtest](https://ursasystemsautomation.com/irtest/) |
| Parcels pouring into the sorter's jackpot lane | [/sorter](https://ursasystemsautomation.com/sorter/) |
| Pump-down tank needs level control and an alarm | [/tank](https://ursasystemsautomation.com/tank/) |
| Data center has to ride through a power or cooling failure | [/datacenter](https://ursasystemsautomation.com/datacenter/) |

## Run the tests

With [Node.js](https://nodejs.org/) installed, from the repository root:

```bash
node --test tests/lab.test.mjs tests/arch.test.mjs
```

## License

Source-available, not open source. This is a summary; the [LICENSE](LICENSE) file governs.

- **Individual learners:** 100% free for personal, non-commercial learning, self-study and home practice.
- **Commercial, hiring and classroom use:** requires a separate written license. This includes employee training, candidate screening, paid courses, hosted services, and instruction by schools or training providers.

To request a license, email [sl@ursasystemsautomation.com](mailto:sl@ursasystemsautomation.com).

## Safety

This is an educational simulator only. Do not use it for engineering design, safety validation or live-equipment procedures. On real equipment, follow the applicable OSHA lockout/tagout, NFPA 70E and manufacturer safety procedures.
