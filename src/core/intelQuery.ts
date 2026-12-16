export const searchScopes = {all:'全部归档',stock:'本股材料',notice:'本股公告',pdf:'本股 PDF 正文',policy:'政策与数据'} as const;
export type SearchScope = keyof typeof searchScopes;
export type MatchMode = 'any'|'all';
export type SearchOptions = {scope?:SearchScope;mode?:MatchMode};
export const windows=[7,30,90,365];
export function splitTerms(input:string){
  return [...new Set(input.trim().split(/[\s,，、]+/).filter(Boolean))];
}
export const verificationStages=['跟踪中','待核实','已确认','已失效','已归档'] as const;
export type Stage=typeof verificationStages[number];
export const counterTerms=['未签订','未涉及','尚未','无实质','澄清','否认','辟谣','更正','取消','延期','终止','不确定','下滑','下降','亏损','违约','立案','问询','处罚','风险提示','不具有','未形成','减值','减持'];
