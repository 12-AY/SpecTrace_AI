import { Link } from 'react-router-dom';
import type { AiJobDto } from '@spectrace/shared';
import { SlideUp } from '../ui/SlideUp';

export const jobTypeLabel = (type: AiJobDto['type']) => (type === 'analysis' ? 'Analysis' : 'Test generation');

/** What a finished job produced. Model output is only ever rendered as text (FR-AI-018). */
export function JobOutcome({ job }: { job: AiJobDto }) {
  if (job.status === 'failed') {
    return (
      <p className="field-error">
        <span className="chip">{job.errorCode}</span> {job.errorMessage}
      </p>
    );
  }
  if (!job.result) return null;
  return (
    <SlideUp>
      {'findings' in job.result ? (
        job.result.findings.length === 0 ? (
          <p>No issues found.</p>
        ) : (
          <ul className="trace" aria-label="Findings">
            {job.result.findings.map((f, i) => (
              <li key={i}>
                <span className="chip">{f.criterion}</span> {f.issue}
              </li>
            ))}
          </ul>
        )
      ) : (
        <ul className="trace" aria-label="Generated drafts">
          {job.drafts.map((d) => (
            <li key={d.testCaseVersionId}>
              <Link to={`/projects/${job.projectId}/test-cases/${d.testCaseId}/versions/${d.testCaseVersionId}/review`}>{d.title}</Link>
            </li>
          ))}
        </ul>
      )}
    </SlideUp>
  );
}
