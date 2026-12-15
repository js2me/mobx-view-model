import { ViewModelBase } from 'mobx-view-model';
import { OnlyViewModel, withPropsViewModel, withViewModel } from './index.js';

class RequiredVM extends ViewModelBase<{ label: string }> {}
class OptionalVM extends ViewModelBase<{ label?: string }> {}

// Compile the public component signatures with Vue's JSX types.
export function checkComponentProps() {
  const Page = withViewModel(RequiredVM, ({ model }) => (
    <span>{model.payload.label}</span>
  ));
  const Direct = withPropsViewModel(RequiredVM, ({ label }) => (
    <span>{label}</span>
  ));
  const payload = { label: 'hello' };
  return [
    <OnlyViewModel model={OptionalVM} />,
    <OnlyViewModel model={RequiredVM} payload={payload} />,
    <Page payload={payload} />,
    <Direct label="hello" />,
    // @ts-expect-error a model with required fields needs a payload
    <OnlyViewModel model={RequiredVM} />,
    // @ts-expect-error label must be a string
    <OnlyViewModel model={RequiredVM} payload={{ label: 1 }} />,
    // @ts-expect-error connected components also require the model payload
    <Page />,
    // @ts-expect-error direct props must match the payload
    <Direct label={1} />,
  ];
}
