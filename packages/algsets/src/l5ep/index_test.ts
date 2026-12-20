import { l5ep } from "./index.ts";
import { checkSet, l5epSpec } from "../zz-last-slot_fixture_test.ts";

checkSet(l5ep, { ...l5epSpec, cases: 12 });
