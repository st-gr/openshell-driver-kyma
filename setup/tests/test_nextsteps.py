import socket
import unittest

from openshell_kyma_setup.nextsteps import free_local_port, next_steps_try, port_is_free


class LocalPortTests(unittest.TestCase):
    def test_takes_8080_when_it_is_free(self):
        self.assertEqual(free_local_port(is_free=lambda port: True), 8080)

    def test_skips_ports_in_use(self):
        self.assertEqual(free_local_port(is_free=lambda port: port not in (8080, 8081)), 8082)

    def test_falls_back_to_8080_when_no_candidate_is_free(self):
        self.assertEqual(free_local_port(is_free=lambda port: False), 8080)

    def test_a_listening_port_is_not_free(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            s.listen(1)
            self.assertFalse(port_is_free(s.getsockname()[1]))


class TryStepsTests(unittest.TestCase):
    def test_the_steps_use_the_given_local_port(self):
        text = next_steps_try("demo", "openshell-demo", "demo-anthropic", "demo-openshell-driver-kyma",
                              local_port=8090)
        self.assertIn("kubectl -n openshell-demo port-forward svc/demo-openshell-driver-kyma 8090:8080", text)
        self.assertIn("openshell gateway add http://127.0.0.1:8090 --name demo-local", text)
        self.assertNotIn("127.0.0.1:8080", text)


if __name__ == "__main__":
    unittest.main()
