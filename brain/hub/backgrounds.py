# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""One optional photograph for Home and each room (design/glass-background/, D).

Use the photo store's local files and bounded retention, in a separate folder: a room
background must never appear in the family's TV slideshow just because it was uploaded.
Like family photos, these leave with the people when the house is handed over.

Without a photo, Glass shows a built-in picture of the room's kind (design/room-pictures/, B).
The panel matches the kind from the room's name; the hub keeps only what a household chose
instead, which stays with the rooms when the people move out.
"""
import json
from .photos import Photos
from .settings import DATA
from .words import wording

# The pictures the panel ships in app/public/rooms/; app/tests/roomPictures.test.ts holds the two lists together.
KINDS = ("living", "kitchen", "dining", "bedroom", "kids", "bathroom", "office", "hallway", "laundry",
         "garage", "garden", "basement", "house")
PLAIN = "plain"


class Backgrounds(Photos):
    def __init__(self, root=None):
        super().__init__(root or DATA / 'backgrounds')

    def choices(self):
        return {p['scope']: p['id'] for p in self.items
                if (p.get('scope') == 'home' or p.get('scope', '').startswith('room:')) and self.file(p['id'])}

    def move(self, was, now):
        """Park a removed room's image for undo; a new room with the old ID must not inherit it."""
        for p in self.items:
            if p.get('scope') == was: p['scope'] = now
        self._save()

    def keep(self, scope, data):
        old = [p for p in self.items if p.get('scope') == scope]
        photo = self.add(data)
        photo['scope'] = scope
        self._save()
        for p in old: self._drop(p)
        self._save()
        return photo['id']

    def forget(self, scope):
        for p in list(self.items):
            if p.get('scope') == scope: self._drop(p)
        self._save()


class RoomPictures:
    """A household's own choice of built-in picture for Home or a room: a kind, or plain."""

    def __init__(self, path=None):
        self.path = path or DATA / 'room-pictures.json'
        try: self.chosen = {k: v for k, v in json.loads(self.path.read_text()).items() if v in KINDS or v == PLAIN}
        except (OSError, ValueError, AttributeError): self.chosen = {}

    def choose(self, scope, picture):
        if picture is None: self.chosen.pop(scope, None)
        elif picture in KINDS or picture == PLAIN: self.chosen[scope] = picture
        else: raise ValueError(wording("backgrounds.noSuchPicture"))
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix('.tmp')
        tmp.write_text(json.dumps(self.chosen, indent=1))
        tmp.replace(self.path)

    def move(self, was, now):
        if was in self.chosen: self.choose(now, self.chosen.pop(was))
