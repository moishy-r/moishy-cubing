import { ejls } from "./index.ts";
import { checkSet, ejlsSpec } from "../zz-last-slot_fixture_test.ts";

checkSet(ejls, { ...ejlsSpec, cases: 16 });
