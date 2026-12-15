import { Component, lazy, Suspense, type ReactNode } from 'react';
import { SlideUp } from './SlideUp';

const LiquidLogo = lazy(() => import('./LiquidLogo'));

/** The logo is decoration: if WebGL or its chunk fails, the page works without it. */
class Optional extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** The frame of the sign-in and sign-up pages. */
export function AuthLayout({ children }: { children: ReactNode }) {
  const webgl = typeof WebGL2RenderingContext !== 'undefined';
return (
    <div className="auth-page">
      <main className="auth">
        <div className="auth-brand">
          <div className="auth-logo" aria-hidden="true">
            {webgl && (
              <Optional>
                <Suspense fallback={null}>
                  <LiquidLogo />
                </Suspense>
              </Optional>
            )}
          </div>
          <p className="auth-name">SpecTrace AI</p>
          <p className="auth-line">Every test traced to the requirement it checks.</p>
        </div>
        <SlideUp className="auth-card" distance={16}>
          {children}
        </SlideUp>
      </main>
    </div>
  );
}
