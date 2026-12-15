import { AnyObject } from "yummies/types";
import { PayloadComparator } from "./config/types.js";
import { isShallowEqual } from "yummies/data";
import * as annotation from "yummies/mobx";

const emptyObject: AnyObject = Object.freeze({});
const noop = (): undefined => {}
const isClient = typeof window !== 'undefined';

if (process.env.NODE_ENV !== 'production') {
  noop.displayName = 'DefaultFallback'
}

const key = '@view-model@';

const marker = Symbol.for(key);
const setComponentProps = Symbol.for(`${key}/set-component-props`);
const prepareAnchorRollback = Symbol.for(`${key}/prepare-anchor-rollback`);

export const _internals = {
  key,
  emptyObject,
  noop,
  isClient,
  marker,
  setComponentProps: setComponentProps as typeof setComponentProps,
  prepareAnchorRollback: prepareAnchorRollback as typeof prepareAnchorRollback,
  comparer: {
    shallow: isShallowEqual,
    strict: annotation.comparer.structural,
  } satisfies Record<Extract<PayloadComparator, string>, any>
}
