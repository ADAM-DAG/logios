import unittest
from unittest.mock import AsyncMock, patch
from server import Engine, available


class PressureTests(unittest.IsolatedAsyncioTestCase):
    async def test_thresholds(self):
        for reading, nano, large in [(b'5000, 0', True, True),
                                     (b'3500, 0', True, False),
                                     (b'2500, 0', False, False),
                                     (b'7000, 85', False, False)]:
            proc = AsyncMock()
            proc.communicate.return_value = (reading, None)
            with patch('server.asyncio.create_subprocess_exec', return_value=proc):
                self.assertEqual(await available('nano', False), nano)
                self.assertEqual(await available('2b', False), large)

    async def test_busy_releases_worker(self):
        engine = Engine()
        engine.model = 'nano'
        engine.proc = proc = AsyncMock()
        proc.returncode = None
        proc.kill = unittest.mock.Mock()
        with patch('server.available', return_value=False):
            response = await engine.run('nano', b'', 'auto', 'clean')
        self.assertEqual(response.status, 503)
        proc.kill.assert_called_once()
        proc.wait.assert_awaited_once()
        self.assertIsNone(engine.proc)
