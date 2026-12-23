# Who can do what

The rules are in [src/home/perms.js](../src/home/perms.js) and tested in [test/hub.test.js](../test/hub.test.js).

## Columns (roles)
- **Owner**: the first person in Settings › People. Their column applies to their phone. This PC (the settings window) is always the owner.
- **Household member**: every other person, through their own paired phone.
- **Hub screen**: anyone tapping the shared TV. It has no keypad, so it can't be asked for a PIN.

## Cells
Each cell is `yes` (allowed), `pin` (asks the phone PIN every time) or `no`.

| Action | Covers | Owner | Household | Hub screen |
| --- | --- | --- | --- | --- |
| `lights` | lights, rooms, all off, Hue scenes | yes | yes | yes |
| `scenes` | Movie, Raid, Bedtime | yes | yes | yes |
| `leaving` | the Leaving scene | pin | pin | no |
| `media` | TV and console power, input, play | yes | yes | yes |
| `snap` | a fresh camera picture | yes | yes | no |
| `arm` | arm or disarm cameras | pin | pin | no |
| `alarm` | set the Ring alarm to off, home or away | pin | pin | no |
| `lists` | shared list, chores, timers | yes | yes | yes |
| `layout` | arrange the Hub's panels | no (locked) | no (locked) | yes |
| `server` | server details | yes (locked) | no | no |
| `settings` | Hub settings, pairing, people | yes (locked) | no (locked) | no (locked) |

## Rules
1. **Least privilege by default.** A new household member or the shared screen starts with the defaults above; the owner can open or close any unlocked cell.
2. **Locked cells can't change.** Settings and pairing happen only on this PC. The owner always keeps server details. Panels are arranged on the Hub screen, so only its cell can change.
3. **No PIN on the shared screen.** Setting a Hub-screen cell to `pin` stores `no`.
4. **Unknown people, actions or values are refused**, never guessed.
5. **Harmless operations** (viewing, refreshing, closing a card) map to no action and are always allowed.
6. **Wrong PINs count toward a lock**: 5 tries, then 15 minutes.
7. **Every decision is logged**, allowed or blocked, in the activity log.
