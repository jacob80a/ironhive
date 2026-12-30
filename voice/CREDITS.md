# The announcer's voice

`announcer.bin` holds every phrase the announcer can say. They were made for Ironhive with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open speech model by hexgrad, voice `am_michael`, licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). It is a synthetic voice, not a recording of a person or of a game.

The phrases were then lowered, evened out and made louder, and cut into single recordings. The app adds the sound of a large hall while it plays them. `add.py` makes more of them in the same voice.
