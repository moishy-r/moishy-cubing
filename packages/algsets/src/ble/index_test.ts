import { ble } from "./index.ts";
import { bleSpec, checkSet } from "../zz-last-slot_fixture_test.ts";

checkSet(ble, { ...bleSpec, cases: 27 });
