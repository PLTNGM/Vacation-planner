/** Типы формы и опций раздела «Кампании планирования» (A8). */

export type CampaignDraft = {
  year: string;
  wishFrom: string;
  wishTo: string;
  approveFrom: string;
  approveTo: string;
  minContinuous: string;
  maxPeriods: string;
  responsibleAccountId: string;
};

export type CampaignAdminOption = {
  id: string;
  label: string;
  initials: string;
  isInactive?: boolean;
};
