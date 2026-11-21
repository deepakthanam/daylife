# Clip 2 of 2: The solution (8 s)

**Tool:** Gemini video generation (Veo), **image-to-video**, 16:9, 8 seconds, with audio.
**Start image:** the last frame of clip 1 (the character with the glowing green orb in their palm, cards
frozen mid-air). If you use Flow, run **Extend** on clip 1 with this prompt instead.

## Prompt (paste as is)

```
Continue seamlessly from the provided first frame, in the same 2.5D flat vector motion-graphics style, the
same warm cream background and muted palette (ink-blue #3b5b85, forest green #3f7a5a, burgundy #8a3b4a,
amber #9a6514), and the same character with short dark curly hair, a mustard-yellow sweater and round
glasses, at the same wooden desk with a silver laptop. No real brand logos, no readable words, no letters
anywhere in the frame.

0–2 s: The green orb in the character's palm floats up and flows into the laptop. A soft green glow
spreads from the laptop and pushes the dark cloud back. The threads pulling cards into the cloud snap
and dissolve.

2–5 s: The frozen cards come back to life and fly into neat order. They slot, one by one, into a tidy
vertical panel on the right side of the laptop screen like stacked cards. The bills line up with green tick
marks. The passport, medical form and bank card drop into a small steel vault drawer inside the laptop; it
closes, and a solid padlock clicks shut with a gentle shimmer. The red fishing-hook envelope shatters into
harmless confetti against a green shield.

5–7 s: A single small, plain shopping-bag tag (nothing personal attached) floats up to a now-friendly white
cloud and comes straight back with three little price-tag cards, which land in the panel. The cloud then
shrinks politely to a small distance. The character relaxes, smiles and sips from a mug.

7–8 s: The camera eases back to a calm, balanced wide shot: the character content at the desk, the laptop
glowing softly green, and the tidy panel on screen. Leave clean, empty cream space in the upper third of
the frame for a title overlay. Hold the final pose still.

Camera: one continuous shot that starts exactly from the first frame, with a gentle pull-back and no cuts.
Smooth, eased motion at 24 fps.

Audio: the tension from the previous clip resolves into bright, warm acoustic guitar and soft marimba. Add
soft "click" sound effects as the cards slot in, a satisfying lock "clunk" for the vault, a glassy tinkle
for the shattered scam card, and a light chime as the price tags return. The same calm, warm narrator
(clear English, mid-paced) says: "Day In Life keeps your life on your device with Gemini Nano — and uses
the cloud only when it must."
```

## Editing the two clips into 15 s
- Join clip 1 → clip 2. Trim about 0.5 s from the start of clip 2, since its first frame duplicates clip 1's
  last frame, and about 0.5 s from the tail of clip 2. That gives 15 s.
- Add the title overlay during the last 1.5 s, in the empty upper third: **Day In Life**, with the subtitle
  *Your life — organised, intelligent, protected.* Optionally add small captions: "On-device with Gemini
  Nano" around 2–4 s of clip 2, and "Cloud only when it must" around 5–7 s.
- Keep the voices consistent. If the narrator's voice differs between clips, mute the generated
  narration on both clips and record or generate one voice-over for the full 15 s, using the two lines
  above.
- Use the app's logo (`public/icons/icon128.png`) for the end card instead of asking the video model
  to draw it.
