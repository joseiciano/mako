import { CATALOG } from '@mako/shared'
import { LandingDumb } from './landing-dumb'
import { buildPricingRows } from './pricing-rows'

const PRICING_ROWS = buildPricingRows(CATALOG)

export function LandingSmart() {
  return <LandingDumb packs={PRICING_ROWS.packs} plans={PRICING_ROWS.plans} />
}
