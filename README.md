# CERES × Vela Cockpit

Read-only desk. The chart is [`@luxalgo/vela`](https://github.com/LuxAlgo/Vela) **0.11.2** (Apache-2.0). This repo does not install `@luxalgo/vela-pinets`.

The built-in Vela attribution mark stays on the chart. The top bar also links **Vela** to https://github.com/LuxAlgo/Vela. See `LICENSE` and `NOTICE`.

Live mode reads `ceres_bridge` and never prices options in the browser. There are no order buttons and no `transmit=True`. **Copy Ticket** copies an unsized advisory line. Thesis Health is the bridge watchdog, read-only.

## Run locally

Start `ceres_bridge` on `127.0.0.1:8765`, then:

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:5173` (or `http://localhost:5173`). The Vite dev server proxies `/v1` — HTTP and WebSocket — to `VITE_CERES_BRIDGE_URL` or `http://127.0.0.1:8765`, so the browser stays same-origin. The bridge only accepts a loopback `Host` and `Origin`.

```bash
npm run typecheck
npm test
npm run lint
npm run build
```

The connection pill reads **Live Bridge**, **Reconnecting**, or **Bridge Offline**. If the bridge is unreachable, the desk switches to **Offline / Demo Preview** and badges `DEMO DATA — NOT LIVE`. That badge is also shown when the toggle is on. Demo math does not run while the pill is Live Bridge.

`H` hides every bridge overlay. Each overlay also has its own switch: S/R & Swings, ORB, Noise Band, Prior Day OHLC, AI Drawings. Off means those prices are not drawn.

## Bridge routes

All read-only.

| Route | Use |
| --- | --- |
| `GET /v1/health` | Sentinel and watchdog |
| `GET /v1/spx/state` | SPX price, levels, breakout, flow, novelty |
| `GET /v1/spxw/ladder` | SPXW rungs, IV, and Greeks from `ceres_quant` |
| `GET /v1/spxw/plan` | Unsized 0DTE advisory plan |
| `WS /v1/stream` | Pushed `SpxStateFrame` updates |

If `sentinel` is not `GREEN`, the ladder abstains, the plan is refused, `ood_novelty` is true, or the state is null, the banner shows the bridge reason and the ladder and plan numbers are withheld.
