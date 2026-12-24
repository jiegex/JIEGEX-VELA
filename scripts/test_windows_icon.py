#!/usr/bin/env python3
"""Negative and round-trip tests for the explicit VELA ICO container."""
from __future__ import annotations

import struct
import unittest

from generate_windows_icon import (
    ICO_ENTRY, ICO_HEADER, SIZES, build_ico, parse_ico, png_payload, verify_ico,
)


class IcoContainerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.payloads = {size: png_payload(size) for size in SIZES}
        cls.valid = build_ico(cls.payloads)

    def test_exact_six_layer_round_trip_and_decode(self):
        verify_ico(self.valid)
        layers = parse_ico(self.valid)
        self.assertEqual([size for size, _ in layers], list(SIZES))

    def test_rejects_truncated_header(self):
        with self.assertRaisesRegex(ValueError, "header is truncated"):
            parse_ico(self.valid[:4])

    def test_rejects_missing_directory_layer(self):
        damaged = bytearray(self.valid)
        # Make the 16px entry duplicate the 32px entry.
        entry_offset = ICO_HEADER.size + 5 * ICO_ENTRY.size
        source_offset = ICO_HEADER.size + 4 * ICO_ENTRY.size
        damaged[entry_offset:entry_offset + ICO_ENTRY.size] = damaged[
            source_offset:source_offset + ICO_ENTRY.size
        ]
        with self.assertRaisesRegex(ValueError, "Duplicate ICO layer"):
            parse_ico(bytes(damaged))

    def test_rejects_out_of_bounds_payload_offset(self):
        damaged = bytearray(self.valid)
        entry_offset = ICO_HEADER.size
        fields = list(ICO_ENTRY.unpack_from(damaged, entry_offset))
        fields[7] = len(damaged) + 100
        ICO_ENTRY.pack_into(damaged, entry_offset, *fields)
        with self.assertRaisesRegex(ValueError, "Invalid payload bounds"):
            parse_ico(bytes(damaged))

    def test_rejects_overlapping_payloads(self):
        damaged = bytearray(self.valid)
        first = list(ICO_ENTRY.unpack_from(damaged, ICO_HEADER.size))
        second_offset = ICO_HEADER.size + ICO_ENTRY.size
        second = list(ICO_ENTRY.unpack_from(damaged, second_offset))
        second[7] = first[7]
        ICO_ENTRY.pack_into(damaged, second_offset, *second)
        with self.assertRaisesRegex(ValueError, "overlap"):
            parse_ico(bytes(damaged))

    def test_rejects_non_png_payload(self):
        damaged = bytearray(self.valid)
        first = list(ICO_ENTRY.unpack_from(damaged, ICO_HEADER.size))
        damaged[first[7]] = 0
        with self.assertRaisesRegex(ValueError, "not a PNG"):
            parse_ico(bytes(damaged))

    def test_rejects_unreferenced_trailing_data(self):
        with self.assertRaisesRegex(ValueError, "trailing or unreferenced"):
            parse_ico(self.valid + b"unexpected")


if __name__ == "__main__":
    unittest.main(verbosity=2)
