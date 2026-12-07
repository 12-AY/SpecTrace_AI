import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ReviewDto, TestCaseVersionDto } from '@spectrace/shared';
import { useReviews } from '../api/hooks';
import { StatusBadge } from '../ui/badges';
import { DataView } from '../ui/DataView';
import { Pagination } from '../ui/Pagination';

/** One version's content: steps, expected result, links, and who or what wrote it. */
export function TestCaseVersionView({ version, projectId }: { version: TestCaseVersionDto; projectId: string }) {
  return (
    <article aria-label={`Version ${version.versionNumber}`}>
      <p>
        <StatusBadge value={version.status} /> <span className="badge">{version.source === 'ai' ? 'AI draft' : 'Written by hand'}</span>{' '}
        <span className="muted">Version {version.versionNumber}</span>
      </p>
      <h3>{version.title}</h3>
      {version.preconditions && (
        <>
          <h4>Preconditions</h4>
          <p className="statement">{version.preconditions}</p>
        </>
      )}
      <h4>Steps</h4>
      <ol className="steps">
        {version.steps.map((s, i) => (
          <li key={i}>
            <p>{s.action}</p>
            <p className="muted">Expected: {s.expected}</p>
          </li>
        ))}
      </ol>
      <h4>Expected result</h4>
      <p className="statement">{version.expectedResult}</p>
      <h4>Linked requirements</h4>
      {version.links.length === 0 ? (
        <p className="muted">Not linked to any requirement.</p>
      ) : (
        <ul>
          {version.links.map((l) => (
            <li key={`${l.requirementId}|${l.criterionCode ?? ''}`}>
              <Link to={`/projects/${projectId}/requirements/${l.requirementId}`}>{l.requirementTitle}</Link>{' '}
              {l.criterionCode ? <span className="chip">{l.criterionCode}</span> : <span className="muted">(whole requirement)</span>}{' '}
              <span className="muted">linked at requirement version {l.linkedAtRequirementVersion}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function ReviewHistory({ versionId }: { versionId: string }) {
  const [page, setPage] = useState(1);
  const reviews = useReviews(versionId, page);
  return (
    <section aria-label="Reviews of this version">
      <h3>Reviews</h3>
      <DataView isLoading={reviews.isLoading} error={reviews.error} data={reviews.data} isEmpty={(d) => d.items.length === 0} emptyMessage="This version has not been reviewed yet." onRetry={() => void reviews.refetch()}>
        {(d) => (
          <>
            <ul className="reviews">
              {d.items.map((r: ReviewDto) => (
                <li key={r.id}>
                  <StatusBadge value={r.decision} /> by {r.reviewerName} <span className="muted">{new Date(r.createdAt).toLocaleString()}</span>
                  {r.feedback && <p className="statement">{r.feedback}</p>}
                </li>
              ))}
            </ul>
            <Pagination page={d.page} pageSize={d.pageSize} total={d.total} onPage={setPage} />
          </>
        )}
      </DataView>
    </section>
  );
}
