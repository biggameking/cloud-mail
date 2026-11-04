---
ownership: shared
version: 2.0.0
name: Signal Newsroom / 信号编辑部
description: 衬线阅读层级、暖纸底、克制分隔线与唯一新闻红信号
tokenSource: design.tokens.json
---

# Signal Newsroom

## Overview

Signal Newsroom serves products whose primary act is reading and scanning authored
material. Hierarchy comes from type scale, whitespace, and editorial rules before
containers. Warm paper supports sustained reading; deep ink supplies authority;
red appears only when information is urgent, current, or actionable.

## Colors

Use `background` for reading fields and `card` only when content needs a true
interaction boundary. `primary` is the publication ink and owns major actions.
Reserve `accent` for categories, live state, active navigation, and short calls
to action. Never turn it into a decorative wash or multi-accent palette.

## Typography

Georgia provides story identity and long-form rhythm without a network font.
System sans-serif is reserved for labels, metadata, controls, and navigation.
Display type may wrap deliberately; reading copy stays within the reading-width
token and uses generous line height. Uppercase belongs to short labels only.

## Components

Buttons are compact and decisive. Cards are exceptional rather than the default
page structure. Separate sections with thin rules; use elevation only when an
interactive object must detach from the reading plane. Forms remain calm and
use the same label language as metadata.

## Do's and Don'ts

- Do lead with a real headline, deck, byline, date, and representative story copy.
- Do distinguish index/feed hierarchy from long-form reading hierarchy.
- Do preserve keyboard focus, reduced motion, contrast, and narrow-width wrapping.
- Don't wrap every story in a dashboard card or use red as decoration.
- Don't import logos, brand copy, remote fonts, imagery, or source components.
- Don't use serif typography as a cosmetic layer over dense operational UI.

## Layout and motion

Use an asymmetrical editorial grid for feature surfaces and a bounded reading
column for articles. Motion is brief and informative: a small hover lift or color
change is sufficient. Content never waits for animation.
