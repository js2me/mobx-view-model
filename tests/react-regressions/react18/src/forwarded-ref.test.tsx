import { render } from '@testing-library/react';
import { withPropsViewModel, type ViewModelProps } from 'mobx-view-model-react';
import { createRef } from 'react';
import { expect, test } from 'vitest';

test.each([false, true])('forwards refs through the observed view with React 18 (memo %s)', memo => {
  class Label {
    text = '';
    setPayload({ text }: { text: string }) { this.text = text; }
  }
  const Item = withPropsViewModel(
    Label,
    ({ model, ref }: ViewModelProps<Label, HTMLSpanElement>) => <span ref={ref}>{model.text}</span>,
    { forwardRef: true, memo },
  );
  const ref = createRef<HTMLSpanElement>();
  const view = render(<Item ref={ref} text="first" />);
  expect(ref.current?.textContent).toBe('first');
  view.rerender(<Item ref={ref} text="next" />);
  expect(ref.current?.textContent).toBe('next');
  const replacement = createRef<HTMLSpanElement>();
  view.rerender(<Item ref={replacement} text="next" />);
  expect(ref.current).toBeNull();
  expect(replacement.current?.textContent).toBe('next');
  view.unmount();
  expect(replacement.current).toBeNull();
});
