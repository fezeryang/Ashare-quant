export type Provider = 'cninfo' | 'local' | 'exa' | 'searxng' | 'pdf';
export type RunStatus = 'running' | 'completed' | 'failed' | 'cancelled';
export interface Catalyst {
  symbol:string; date:string; label:string; title:string; quote:string; page:number;
  url:string; announcementId:string; hash:string;
}
export interface SourceItem {
  provider:Provider;
  title:string;
  url:string;
  publishedAt:string|null;
  announcementId?:string;
  excerpt?:string;
  page?:number;
  firstSeenAt:string;
  availableAt:string;
  hash:string;
  sourceHash:string;
  version:number;
  blocked?:boolean;
  document?:{sha256:string;ingestedAt:string;pageCount:number;chunkCount:number;status:string};
  eventType?:string;
  catalysts?:Catalyst[];
}
export interface DiscoveryStage {
  name:string;
  start:string;
  end?:string;
  ms?:number;
  detail?:string;
}
export interface DiscoveryTask {
  id:string;
  symbol:string;
  provider:Provider;
  query:string;
  startedAt:string;
  finishedAt?:string;
  status:RunStatus;
  error?:string;
  stages:DiscoveryStage[];
  results:SourceItem[];
  page?:{total:number|null;fetched:number};
  costUsd:number|null;
  trigger:'manual'|'monitor';
}
export interface DiscoveryState {
  symbol:string;
  name?:string;
  enabled:{exa:boolean;searxng:boolean};
  watch?:{next:string};
  runs:DiscoveryTask[];
  cached:SourceItem[];
  catalysts:Catalyst[];
  lastSync?:string;
}
