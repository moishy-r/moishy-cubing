import { ttll } from "./index.ts";
import { checkSet, ttllSpec } from "../zz-last-slot_fixture_test.ts";

// Coverage of the whole state space, with the fall-throughs for the states this set leaves to
// another, is proved where the step is assembled: @moishy/steps' zz-last-slot_test.ts.
checkSet(ttll, { ...ttllSpec, cases: 72 });
