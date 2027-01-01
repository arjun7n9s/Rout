# Data

Files Rout fetches when somebody needs them. They are not in the installer. The app asks for them by commit and checks them
against a checksum, so a file here is never changed: a newer one gets the next number.

| File | What it is | Made by |
| --- | --- | --- |
| `props-1.gz` | The catalogue of the prop house: 80,165 free 3D models, what each one shows, who made it, and where it is | `scripts/props.py` |

The models themselves stay where they are. They come from [Objaverse 1.0](https://objaverse.allenai.org) and belong to the
people who made them, under CC0 or CC BY 4.0. Which of them are any good is from
[Objaverse++](https://huggingface.co/datasets/cindyxl/ObjaversePlusPlus), and what they show from
[Cap3D](https://huggingface.co/datasets/tiange/Cap3D). All three are shared under ODC-By 1.0.
