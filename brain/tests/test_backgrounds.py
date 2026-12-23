# SPDX-FileCopyrightText: 2026 Temitope Adeyeri
# SPDX-License-Identifier: AGPL-3.0-or-later
"""Room photographs stay on the hub, separate from the family's picture frame."""
import tempfile, unittest
from pathlib import Path
from hub.backgrounds import Backgrounds, RoomPictures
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


class Choosing(unittest.TestCase):
    def test_a_choice_is_a_kind_or_plain_kept_across_restarts_and_moved_with_its_room(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'room-pictures.json'
            p = RoomPictures(path)
            p.choose('room:den', 'garden'); p.choose('home', 'plain')
            with self.assertRaises(ValueError): p.choose('room:den', 'castle')
            self.assertEqual(RoomPictures(path).chosen, {'room:den': 'garden', 'home': 'plain'})
            p.move('room:den', 'removed:den'); p.move('removed:den', 'room:den-2')
            self.assertEqual(p.chosen, {'home': 'plain', 'room:den-2': 'garden'})
            p.choose('home', None)
            self.assertEqual(RoomPictures(path).chosen, {'room:den-2': 'garden'})

    def test_a_damaged_file_means_every_room_follows_its_name(self):
        with tempfile.TemporaryDirectory() as root:
            path = Path(root) / 'room-pictures.json'
            path.write_text('{"home": "castle", "room:a": "kitchen"')
            self.assertEqual(RoomPictures(path).chosen, {})
            path.write_text('{"home": "castle", "room:a": "kitchen"}')
            self.assertEqual(RoomPictures(path).chosen, {'room:a': 'kitchen'})


class Routes(ApiTest):
    def test_a_chosen_picture_reaches_every_screen_and_null_goes_back_to_the_name(self):
        r = self.client.put('/backgrounds/room:living/picture', json={'picture': 'garden'})
        self.assertEqual((r.status_code, r.json()), (200, {'room:living': 'garden'}), r.text)
        self.assertEqual(self.client.get('/ambient').json()['pictures'], {'room:living': 'garden'})
        self.assertEqual(self.client.put('/backgrounds/home/picture', json={'picture': 'castle'}).status_code, 400)
        self.assertEqual(self.client.put('/backgrounds/room:missing/picture', json={'picture': 'garden'}).status_code, 404)
        self.assertEqual(self.client.put('/backgrounds/room:living/picture', json={'picture': None}).json(), {})
        self.assertEqual(self.client.get('/ambient').json()['pictures'], {})

    def test_strangers_cannot_choose_pictures(self):
        self.lock_the_house('4821'); self.client.cookies.clear()
        self.assertIn(self.client.put('/backgrounds/home/picture', json={'picture': 'plain'}).status_code, (401, 403))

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
