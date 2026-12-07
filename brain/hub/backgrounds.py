# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""One optional photograph for Home and each room (design/glass-background/, D).

Use the photo store's local files and bounded retention, in a separate folder: a room
background must never appear in the family's TV slideshow just because it was uploaded.
Like family photos, these leave with the people when the house is handed over.
"""
from .photos import Photos
from .settings import DATA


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
