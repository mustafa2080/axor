import { CircuitTrace, GlowLink, Loading } from '../../../components/ui.tsx'
import { NOUNS, countPhrase } from '../../../lib/plural.ts'
import { plansHref } from '../../../lib/public-catalog.ts'
import { startingPrice, trialRange } from '../../../lib/public-plans.ts'
import { MARKETING_PATHS, systemPath } from '../../../lib/site-routes.ts'
import { CatalogFailed } from '../../CatalogView.tsx'
import { Latin } from '../../parts.tsx'
import { SystemState } from '../parts.tsx'
import { plansOf, systemName, systemOf } from '../world-helpers.ts'
import type { PageProps } from '../page-parts.tsx'
import { BleedHero, Fact } from '../page-parts.tsx'

export function LogisticsPage({ content, catalog, reloadCatalog }: PageProps) {
  const page = content.logistics
  const product = systemOf(catalog, 'stark')
  const plans = plansOf(catalog, product)
  const price = startingPrice(plans)
  const trial = trialRange(plans)
  return (
    <>
      <BleedHero page={page} image="world-logistics" alt={page.imageAlt} scene="shipment-route" />
      <section className="world-section" id="world-journey" aria-labelledby="world-journey-title">
        <div className="world-section-head">
          <h2 id="world-journey-title">{page.journeyTitle}</h2>
          <p>{page.journeyLead}</p>
        </div>
        <ol className="world-journey">
          {page.journey.map((stop, index) => (
            <li className="world-stop" key={stop.title}>
              <span className="world-stop-mark">{index + 1}</span>
              <h3>{stop.title}</h3>
              <p>{stop.text}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="world-section" id="world-arrival" aria-labelledby="world-arrival-title" data-reveal>
        <div className="panel panel-holo world-arrival">
          <CircuitTrace variant="corner" />
          <h2 id="world-arrival-title">
            {page.arrivalTitle} <Latin>{systemName(product, 'stark')}</Latin>
          </h2>
          <p>{page.arrivalLead}</p>
          {catalog.status === 'loading' ? <Loading /> : null}
          {catalog.status === 'error' ? <CatalogFailed message={catalog.message} reload={reloadCatalog} /> : null}
          {catalog.status === 'ready' && product === null ? <p className="world-note">{page.missing}</p> : null}
          {product === null ? null : (
            <dl className="world-facts">
              <Fact label={content.hub.systemsLabel}>
                <Latin>{product.name}</Latin> <SystemState product={product} content={content} />
              </Fact>
              {product.activities.length > 0 ? (
                <Fact label={page.activitiesLabel}>
                  <span className="world-chips">
                    {product.activities.map((activity) => (
                      <span className="chip chip-fill" key={activity.code}>
                        {activity.name}
                      </span>
                    ))}
                  </span>
                </Fact>
              ) : null}
              {price === null || price.amount === null ? null : (
                <Fact label={page.priceLabel}>
                  <span className="world-system-amount">{price.amount}</span> {price.unit}
                </Fact>
              )}
              {trial === null ? null : <Fact label={page.trialLabel}>{trial.min === trial.max ? countPhrase(trial.max, NOUNS.day) : `من ${trial.min} لـ ${countPhrase(trial.max, NOUNS.day)}`}</Fact>}
            </dl>
          )}
          <p className="world-links">
            <GlowLink href={systemPath('stark')}>{page.details}</GlowLink>
            <a className="btn" href={plansHref({ product: 'stark' })}>
              {page.plans}
            </a>
            <a className="btn" href={MARKETING_PATHS.trial}>
              {page.trial}
            </a>
          </p>
        </div>
      </section>
    </>
  )
}
