import { cpls } from "./index.ts";
import { checkSet, cplsSpec } from "../zz-last-slot_fixture_test.ts";

// Coverage of the whole state space, with the fall-throughs for the states this set leaves to
// another, is proved where the step is assembled: @moishy/steps' zz-last-slot_test.ts.
checkSet(cpls, { ...cplsSpec, cases: 114 });
