# Demo quiz media

`make.py` draws and synthesises the pictures and clips of the Full tour demo quiz
(`assets/demos/full-tour/media/`). Nothing is downloaded or traced: the pictures are plain
shapes drawn with Pillow, the video is frames drawn the same way with beeps, and the sound
clip is the traditional, public-domain tune "Twinkle, Twinkle, Little Star" played with sine
tones. So the files are this project's own work, under the repository's licence.

Run it from the repository root when a picture or clip needs to change:

```sh
python3 tools/demo-media/make.py      # needs Python 3 with Pillow, and ffmpeg
```

It prints the counts the quiz's answers depend on (47 dots, 23 stars, 3 red circles in the
video). If you change them, change the answers in `assets/demos/full-tour/quiz.json` too;
`tests/quizzes/demos.test.ts` and `tests/night/demos.test.ts` check the quiz files.
This folder is development tooling only; the binary embeds only `assets/` and `public/`.
