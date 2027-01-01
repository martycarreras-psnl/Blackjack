# Blackjack

A 3D blackjack table that runs in the browser. Play alone or with up to six simulated players who make the mistakes real people make, then replay a round to see whether their mistakes changed your result.

Play money only. There is no server, account or tracking, and the game makes no requests to other sites. Your progress stays in your browser.

![The table on a desktop, with six other players](docs/desktop.webp)

## What you can do

- **Choose your table.** Seven seats, zero to six other players, and any seat for you.
- **Choose how well the others play.** Set each player or the whole table: Expert (0% mistakes), Solid (about 5%), Casual (about 15%), Beginner (about 30%), or Custom (0 to 50%). The percentage is the share of their decisions that differ from basic strategy. They go wrong in believable ways, such as standing on 16 against a 10 or taking insurance. **Randomize** gives each player their own level, drawn from the four named ones, which you can then change or draw again.
- **Replay a round without the mistakes.** See [Mistake replay](#mistake-replay).
- **Get coached.** Ask for a hint before you act, a grade afterwards, or neither. The coach explains why a play is right.
- **Follow your results.** Win rate, streaks, strategy accuracy, your most frequent mistakes and a bankroll chart.
- **Play at your own pace.** No timer. You can change the animation speed, sound, motion and graphics quality. Graphics quality also drops by itself on slower devices.
- **Install it and play offline.** After the first visit the game works without a connection.

### Keyboard

| Key | Action |
| --- | --- |
| H, S, D, P, R | Hit, stand, double, split, surrender |
| Y, N | Take or decline insurance |
| Space or Enter | Deal, or skip ahead |
| 1 to 4 | Add a chip |
| Z, C | Undo a chip, clear the bet |
| B | Change the bet |
| V | Replay with the mistakes corrected |
| M, ? | Sound on or off, rules |

## Rules

- Six decks, reshuffled after about 75% of the shoe (234 of 312 cards).
- Blackjack pays 3 to 2. The dealer stands on all 17s, including soft 17.
- The dealer checks for blackjack with an ace or ten-value card showing, before anyone plays.
- Double on any first two cards, including after a split. You need enough chips for the full double.
- Split up to four hands. Any two ten-value cards count as a pair. Split aces receive one card each and cannot be split again. A 21 on a split hand is not a blackjack.
- Late surrender on the first two cards, but not after a split. Insurance costs half the bet and pays 2 to 1.
- A hand of 21 stands by itself.
- You start with $1,000 and can reset it at any time.

## Do other players' mistakes hurt you?

Everyone draws from the same shoe, so another player's choice really does change which card you or the dealer gets next. A mistake can help you or hurt you. It swings single hands in both directions but does not change your long-run odds.

### Mistake replay

After a round in which another player made a mistake, you can replay it with their play corrected. The game deals the round again from the same shoe and compares your two results.

**Kept the same**

- The order of the cards and where the round started in the shoe.
- The seats, every bet and the money you had available.
- Your insurance choice.
- Your decisions. When the replay gives you a hand you really faced (same total, same kind of hand, same dealer card, same options), you do what you did.

**Changed**

- Every simulated player follows basic strategy for the cards they now see.

When another player takes more or fewer cards, yours can change too, and you may meet a hand you never faced. There is no real decision to copy in that case, so basic strategy fills in, and the replay tells you that it did.

## Checking the maths

The game engine is separate from the graphics and fully determined by its seed, so any round can be reproduced. The tests cover the rules, payouts, splits, the strategy table, the simulated players' mistake rates and the replay.

`npm run simulate` plays basic strategy through the same engine the game uses and compares the result with the [published house edge](https://casinogamessimulator.com/blackjack/strategy/6-deck-dealer-stands-soft-17/) for these rules, 0.334%.

| Shuffle | Rounds | House edge | 95% margin of error | Difference from published |
| --- | --- | --- | --- | --- |
| Before every round | 1,500,000,012 | 0.3344% | ±0.0058 points | +0.0004 points |
| At the cut card, as the game deals | 3,000,000,010 | 0.3570% | ±0.0041 points | +0.0230 points |

The edge is the average loss as a share of the first bet. With a fresh shuffle before every round, the result matches the published figure. Dealing to a cut card costs the player slightly more, because rounds that use many small cards reach the cut card sooner.

## Running it

You need Node.js 22.18 or later.

```sh
npm install
npm run dev        # development server
npm test           # automated tests
npm run build      # production files in dist/
npm run preview    # serves dist/ at http://localhost:4173/Blackjack/
npm run simulate   # house edge over 200 million rounds
```

Offline play works only in the production build.

| Folder | Contents |
| --- | --- |
| `src/engine` | Rules, shoe, strategy, simulated players and replay. No browser code. |
| `src/scene` | The Three.js table, cards, chips, figures and camera |
| `src/app` | Game flow, saving, statistics and sound |
| `src/ui` | Buttons, labels and dialogs |
| `scripts` | House edge simulation, and calibration of the mistake rates |

## Publishing

Nothing is published yet, and nothing publishes by itself. The address will be <https://martycarreras-psnl.github.io/Blackjack/>. To publish:

1. Make the repository public, under **Settings > General > Danger Zone**. GitHub Pages needs this on the free plan.
2. Under **Settings > Pages**, set **Source** to **GitHub Actions**.
3. Under **Actions**, choose **Publish to GitHub Pages** and select **Run workflow**. The workflow appears there once it is on the default branch.

Repeat step 3 to publish a new version. To publish on every change instead, add a `push` trigger for `main` in `.github/workflows/pages.yml`.

## Credits and licences

The table, cards, chips, figures, icons and sounds were made for this project. It also uses:

- [Three.js](https://threejs.org), MIT licence
- Bodoni Moda, SIL Open Font License 1.1
- Instrument Sans, SIL Open Font License 1.1

The full texts are in [`licenses`](licenses) and ship with the game. No licence has been chosen for the game's own code yet, so the usual copyright rules apply.
