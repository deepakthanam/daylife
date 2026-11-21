# Clip 1 of 2: The challenge (8 s)

**Tool:** Gemini video generation (Veo), text-to-video, 16:9, 8 seconds, with audio.
**Continuity:** clip 2 starts from this clip's **final frame**. Download the clip, export its last frame as a
PNG, and give that PNG to clip 2 as the starting image. If you use Flow, choose **Extend** instead.

## Prompt (paste as is)

```
A 2.5D motion-graphics animated story in a soft, flat vector style with subtle paper texture and gentle
depth of field. Warm cream background (#f6f2ea), muted ink-blue (#3b5b85), forest green (#3f7a5a),
burgundy (#8a3b4a) and amber (#9a6514) accents, rounded shapes, thin dark outlines. No real brand logos,
no readable words, no letters anywhere in the frame.

Main character, kept identical throughout: a friendly young adult with short dark curly hair, a mustard-yellow
sweater and round glasses, seated at a small wooden desk in front of an open silver laptop, shown in
three-quarter view from the left.

0–3 s: Calm start. The camera slowly pushes in. Then the laptop screen bursts open and dozens of flat
icon-cards fly out and swirl around the character like a paper storm: electricity bills with red due-date
stamps, a passport booklet, envelopes, shopping-bag tags, calendar pages and medical forms. The character
leans back, overwhelmed.

3–6 s: A few cards flash warning-red: a fishing-hook envelope (a scam message) and a crooked link chain.
Then a large grey cloud appears at the top of the frame. Thin glowing threads pull the sensitive cards
(the passport, the medical form, the bank card) up into the cloud. As each card is sucked away, its small
padlock icon cracks open. The character reaches up, worried.

6–8 s: Everything slows almost to a freeze. The swirling cards hang mid-air and the cloud darkens. The
character looks down at their palm, where a tiny warm-green glowing orb, like a small chip of light, appears
and pulses once. End on a steady, well-lit medium shot: the character centred, the orb glowing in their
open palm, and the cards suspended around them. Hold this final pose still for the last half-second.

Camera: one continuous shot with a slow push-in and no cuts. Smooth, eased motion at 24 fps.

Audio: rising, slightly tense pizzicato strings and paper-flutter sound effects, and a soft notification
"ping" for each red card. A low whoosh plays as the cards are pulled into the cloud, and the music drops to
near silence when the orb appears. A calm, warm narrator (clear English, mid-paced) says: "Bills, passports,
scam messages, endless tabs. Life is scattered — and most AI ships all of it to the cloud."
```

## Notes for regenerating
- If any text or letters appear on the cards, add "icons only, blank labels" and regenerate. Put titles in
  during editing; don't rely on the video model to draw them.
- The final frame matters most. Character centred, orb in palm, cards frozen mid-air. Regenerate until
  it's clean.
- If the narration runs past 8 s, shorten it to: "Life is scattered across endless tabs — and most AI sends
  it all to the cloud."
