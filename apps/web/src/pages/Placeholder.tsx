/** Pages delivered in WP11 and WP12. The route and role-gated navigation already exist. */
export function Placeholder({ title }: { title: string }) {
  return (
    <section>
      <h2>{title}</h2>
      <p className="muted">This page is built in a later work package.</p>
    </section>
  );
}
