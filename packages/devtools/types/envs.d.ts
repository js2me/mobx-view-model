declare interface BuildEnvVariables {
  version: 'global' | 'default' | 'inspector';
  isDev: boolean;
}

declare const buildEnvs: BuildEnvVariables;
