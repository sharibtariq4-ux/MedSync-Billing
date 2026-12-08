import { SetMetadata } from "@nestjs/common";

export const ALLOW_WITHOUT_TWO_FACTOR_KEY = "medsync:allow-without-two-factor";

/**
 * Lets staff who still have to turn on two-step sign-in use a route. Only for what
 * they need to finish setting it up; AccessTokenGuard refuses everything else.
 */
export const AllowWithoutTwoFactor = () => SetMetadata(ALLOW_WITHOUT_TWO_FACTOR_KEY, true);
