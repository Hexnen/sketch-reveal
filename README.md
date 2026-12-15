# Moinen's Sketch Reveal: Splashes & Transitions

[![Foundry VTT v14](https://img.shields.io/badge/Foundry_VTT-v14-f06a2f)](https://foundryvtt.com)
[![Latest release](https://img.shields.io/github/v/release/Hexnen/sketch-reveal?label=release)](https://github.com/Hexnen/sketch-reveal/releases/latest)

Big moments for your table: a pencil sketch that paints itself in colour as a full-screen splash or as the way into a
new scene, a TV-style news bar over the map, a spinning newspaper front page that carries the players into the next
scene, and layered panoramas with a moving camera. Everything is a preset you can reuse, and every client prepares
before a splash starts, so all players see it at the same moment.

![A splash in progress: paint spreading over the sketch](docs/images/splash.webp)
<sub>A splash in progress: colour spreads over the sketch; the title fades in later.</sub>

## Contents

- [Features](#features)
- [Splashes and scene transitions](#splashes-and-scene-transitions)
- [News bar](#news-bar)
- [Spinning newspaper](#spinning-newspaper)
- [Panorama](#panorama)
- [Optional modules](#optional-modules)
- [Installation](#installation)
- [Getting started](#getting-started)
- [For module developers](#for-module-developers)
- [Credits](#credits)

## Features

| | |
|---|---|
| **Sketch to painting** | Four colour effects (spread, speedpaint, brush strokes, watercolor), a drawing phase, paper, camera zoom, a title, lights that turn on |
| **Splashes** | On demand for everyone, after all clients report ready; or for you only |
| **Scene transitions** | A reveal when a scene is activated or viewed, with per-scene images and overrides |
| **News bar** | A live TV-style bar over the map in three looks, looping or a single pass |
| **Spinning newspaper** | The players' view becomes the photo on a front page that spins away into the new scene |
| **Panorama** | Painted layers with parallax, cinema bars, weather and atmosphere |
| **Presets** | A manager in the scene controls, JSON import and export, macros by drag and drop, WebM export |

## Splashes and scene transitions

![The preset manager](docs/images/manager.webp)
<sub>The manager: splashes, scene transitions and news bars, each with **Play for me**, **Show to everyone**, **Edit** and more.</sub>

Open the manager with the **Reveal** button (brush icon) in the scene controls, GM only. Built-in examples are
read-only: duplicate one to edit it.

- **Show to everyone** waits until every active client has loaded the images (up to 90 s, then it tells you who
  is late). **Preload images on all clients** warms them up in advance.
- **Scene transitions** play on each client when it draws the new scene, after it has prepared.
- **Export WebM** renders the preset to a video file in the browser.
- Drag a preset's thumbnail to the macro bar to get a macro that plays it.

![The Reveal tab of a scene](docs/images/scene-tab.webp)
<sub>Scene configuration → **Reveal**: the preset, the trigger, the scene's own images and overrides.</sub>

Each scene can pick a preset, a trigger (**when activated for players** or **whenever the scene is viewed**) and its
own sketch and painted images (an empty painted image means the scene background). Overrides store only the values
you change.

Note: the labels of the colour effects, the title styles and some editor fields are still in Polish in this version.

## News bar

![The news bar in its three looks](docs/images/news-bar.webp)
<sub>The news bar, top to bottom: **Wire** (teleprinter tape), **Broadcast** and **Signal** (sci-fi feed).</sub>

A bar between the tool column and the sidebar, above the macro bar. It moves up out of the way of other modules'
bottom panels, and clicks still pass through it.

- **Mode**: loop until taken down (optionally after N minutes) or a single pass. **Style**: flip one item at a time
  or a continuous crawl.
- The items editor works like a script: one row per item, `LABEL | text`, paste many lines at once, reorder with
  Alt+Up/Down, **Apply** saves without closing.
- Put it on air from the manager (antenna icon), a macro, or `api.ticker.start(id)`. Late joiners see it too.

## Spinning newspaper

![A front page from the newspaper transition](docs/images/newspaper.webp)
<sub>The classic look: the players' own view becomes the front-page photo.</sub>

A scene transition in two looks: a classic US broadsheet of the 1930s-40s and a modern full-colour tabloid. The
mastheads are invented ("The Harbor City Clarion", "Metro Flash"); you write the front page in the preset (headline,
banner, caption and six more headlines), and a scene can override the texts. With **Photo session** a press
photographer first takes shots of the groups of tokens each player can see, and the prints land in their places on
the page. Flashes are capped at three per second.

## Panorama

![A panorama with cinema bars and a title](docs/images/panorama.webp)
<sub>A panorama: painted layers from sky to foreground, black bars and a title.</sub>

An on-demand splash made of painted layers. The camera drifts and pushes in, the layers move with parallax (or follow
the cursor), and you can add a moving sky, haze, low fog, fog wisps, sun rays, water glint, a sky signal, flickering
lamps, rain, a vignette and small sprites. Cinema bars slide or open; the entrance fades in or raises the layers.
Five built-in examples are included.

With reduced motion on, panoramas drop the drift, rain and bar movement; the news bar and the newspaper switch to calm fades too.

## Optional modules

- [Media Optimizer (Local)](https://github.com/Hexnen/local-media-optimizer): an **Optimize images** button in the
  editor makes WebP copies (up to 4096 px) of the sketch and painting.
- [Moinen's AI Gen](https://github.com/Hexnen/ai-image-gen): **Generate painted image (AI)** and **Sketch from painted
  (AI)** in the editor and the scene tab, GM only. These are paid calls through AI Gen; a dialog shows the estimated
  cost first.
- **Detect lights (AI)** in the editor's glow section asks a vision model on OpenRouter where the lights are; it needs
  your own OpenRouter key (**API keys** in the module settings, GM only) and costs a little per call.

Each client can lower the preview resolution, cap the frame rate, use lighter title animations, show an FPS counter
or let the module lower the quality on its own when the frame rate stays low.

## Installation

In Foundry: **Add-on Modules → Install Module**, paste this manifest URL and click **Install**:

```
https://github.com/Hexnen/sketch-reveal/releases/latest/download/module.json
```

**Requirements**

- Foundry VTT **v14**.
- A browser with WebGL2 (any current desktop browser).

## Getting started

1. Enable **Moinen's Sketch Reveal** in your world.
2. Click **Reveal** in the scene controls and press **Play for me** on an example.
3. Duplicate an example, pick your own sketch and painted image (same framing), and **Save**.
4. Press **Show to everyone**, or set the preset on a scene's **Reveal** tab as its transition.

## For module developers

`game.modules.get("sketch-reveal").api` opens the manager, shows a preset to everyone, drives the news bar
(`ticker.start / stop / toggle / onAir / preview`) and previews the newspaper. The hook `sketchReveal.resolveScene`
lets another module choose a reveal for scenes that have none. The detailed notes (in Polish) are in
[docs/REFERENCE.md](docs/REFERENCE.md); building the bundled reveal engine: `npm install && npm run build`.

Interface languages: English and Polish.

## Credits

Sources of the panorama samples: [samples/panorama/SOURCES.md](samples/panorama/SOURCES.md). The repository has no licence file.

Made by Hexnen. Bugs and ideas: [issues](https://github.com/Hexnen/sketch-reveal/issues).
