# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Room photographs stay on the hub, separate from the family's picture frame."""
import tempfile, unittest
from pathlib import Path
from hub.backgrounds import Backgrounds
from tests.apptest import ApiTest
from tests.test_photos import JPEG, PNG


class Keeping(unittest.TestCase):
    def test_a_removed_room_can_be_brought_back_under_a_new_id(self):
        with tempfile.TemporaryDirectory() as root:
            p = Backgrounds(Path(root))
            photo = p.keep('room:living', JPEG)
            p.move('room:living', 'removed:living')
            self.assertEqual(p.choices(), {})
            p.move('removed:living', 'room:new-living')
            self.assertEqual(p.choices(), {'room:new-living': photo})

    def test_replace_restart_remove_and_clear(self):
        with tempfile.TemporaryDirectory() as root:
            p = Backgrounds(Path(root))
            a = p.keep('home', JPEG)
            b = p.keep('home', PNG)
            self.assertIsNone(p.file(a))
            self.assertEqual(Backgrounds(Path(root)).choices(), {'home': b})
            with self.assertRaises(ValueError): p.keep('home', b'not a photo')
            self.assertEqual(p.choices(), {'home': b})
            p.forget('home')
            self.assertEqual(p.choices(), {})
            p.keep('room:living', JPEG)
            p.clear()
            self.assertFalse(Path(root).exists())


class Routes(ApiTest):
    def test_room_photos_are_independent_and_bad_replacements_leave_them_intact(self):
        first = self.client.post('/backgrounds/room:living', content=JPEG)
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(self.client.post('/backgrounds/room:living', content=b'bad').status_code, 400)
        self.assertEqual(self.client.get('/ambient').json()['backgrounds'], first.json())
        from hub.photos import MAX_BYTES
        self.assertEqual(self.client.post('/backgrounds/room:living', content=b'x' * (MAX_BYTES + 1)).status_code, 413)
        self.assertEqual(self.client.get('/ambient').json()['backgrounds'], first.json())

    def test_house_photo_reaches_ambient_but_never_the_tv_album(self):
        r = self.client.post('/backgrounds/home', content=JPEG)
        self.assertEqual(r.status_code, 200, r.text)
        photo = r.json()['home']
        self.assertEqual(self.client.get('/ambient').json()['backgrounds']['home'], photo)
        self.assertEqual(self.client.get('/photos').json()['photos'], [])
        image = self.client.get('/backgrounds/photos/' + photo)
        self.assertEqual((image.status_code, image.content), (200, JPEG))
        self.assertEqual(self.client.delete('/backgrounds/home').json(), {})
        self.assertEqual(self.client.get('/backgrounds/photos/' + photo).status_code, 404)

    def test_unknown_room_or_scope_is_refused(self):
        for target in ['room:missing', 'random']:
            self.assertEqual(self.client.post('/backgrounds/' + target, content=JPEG).status_code, 404)

    def test_strangers_cannot_read_or_change_photos(self):
        self.lock_the_house('4821'); self.client.cookies.clear()
        self.assertIn(self.client.post('/backgrounds/home', content=JPEG).status_code, (401, 403))
        self.assertIn(self.client.get('/backgrounds/photos/1111111111111111').status_code, (401, 403))
