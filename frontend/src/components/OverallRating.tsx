import { DISCOVERY_LABELS, discoveryGrade } from '../../../shared/discovery'
import type { BuildingReport } from '../domain'
import { GradeBadge } from './ui'

export function OverallRating({ report }: { report: BuildingReport }) {
  const rating = report.overallRating
  const grade = rating ? discoveryGrade(rating.score) : report.overall
  const categories = rating?.categories ?? []
  const scores = categories.map(item => Math.round(item.score))
  const highest = Math.max(...scores)
  const lowest = Math.min(...scores)
  const categoryNames = (score: number) => categories
    .filter((_, index) => scores[index] === score)
    .map(item => DISCOVERY_LABELS[item.category])
    .join(', ')

  return <section className="panel overall-rating" aria-labelledby="overall-rating-title">
    <div className="overall-rating-heading">
      <h2 id="overall-rating-title">Overall rating</h2>
      {grade && grade !== 'N/A' && <GradeBadge letter={grade} />}
    </div>
    {rating ? <>
      <div className="overall-rating-metrics">
        <p><strong>{Math.floor(rating.score)}</strong><span> / 100</span></p>
        <p>{Math.round(rating.confidence * 100)}% confidence</p>
      </div>
      {highest > lowest && <dl className="overall-rating-categories">
        <div><dt>Strongest</dt><dd>{categoryNames(highest)}</dd></div>
        <div><dt>Weakest</dt><dd>{categoryNames(lowest)}</dd></div>
      </dl>}
      <p className="muted">Uses the Discovery scoring model and available report records.</p>
    </> : <p className="muted">{report.building.sample && grade
      ? report.confidence
      : 'Unrated. There isn’t enough public-record evidence to calculate an overall score.'}</p>}
  </section>
}
