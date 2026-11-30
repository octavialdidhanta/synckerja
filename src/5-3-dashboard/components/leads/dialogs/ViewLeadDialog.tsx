import React from 'react';
import { Link } from 'react-router-dom';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";
import { Button } from "@/shared/components/ui/button";
import { Badge } from "@/shared/components/ui/badge";
import { X, User, Calendar, BarChart3, Activity, Megaphone, MessageCircle, Magnet } from "lucide-react";
import { format } from "date-fns";
import { NewLead } from '@/shared/types/leads';
import { LeadCtwaAdInfo } from '@/5-3-dashboard/components/leads/LeadCtwaAdInfo';
import {
  getLeadStatusDisplayName,
} from '@/5-1-leads-management/utils/leadStatusDisplay';
import {
  formatLeadWebPropertyCell,
  normalizeApiLeadCreatedByDisplay,
  normalizeApiLeadSourceDisplay,
  resolveApiLeadSourceColorKey,
} from "@/5-3-dashboard/lib/apiLeadDisplayLabels";

interface ViewLeadDialogProps {
  open: boolean;
  onClose: () => void;
  lead: (NewLead & {
    _fromLeadMagnet?: boolean;
    _leadMagnetConversationId?: string | null;
    _leadMagnetCampaignName?: string | null;
    _leadMagnetKeyword?: string | null;
    _leadMagnetEnrollmentStatus?: string | null;
    _leadMagnetPlatform?: 'instagram' | 'facebook' | null;
    _leadMagnetCampaignId?: string | null;
    _leadMagnetMediaCaption?: string | null;
    _leadMagnetMediaPermalink?: string | null;
  }) | null;
}

export const ViewLeadDialog = ({
  open,
  onClose,
  lead
}: ViewLeadDialogProps) => {
  if (!lead) return null;

  const formatDate = (dateString: string) => {
    try {
      return format(new Date(dateString), 'dd MMM yyyy, HH:mm');
    } catch {
      return dateString;
    }
  };

  const getFUPriorityColor = (priority?: string) => {
    const colors = {
      'High': 'bg-red-100 text-red-700',
      'Medium': 'bg-yellow-100 text-yellow-700', 
      'Low': 'bg-green-100 text-green-700'
    };
    return colors[priority as keyof typeof colors] || colors.Medium;
  };

  const getStatusColor = (status?: string) => {
    const colors = {
      'Open': 'bg-red-100 text-red-700',
      'In Progress': 'bg-yellow-100 text-yellow-700',
      'Closed': 'bg-green-100 text-green-700'
    };
    return colors[status as keyof typeof colors] || colors.Open;
  };

  const hasAttributionDetail =
    Boolean(
      (lead.utm_source ?? '').trim() ||
        (lead.utm_medium ?? '').trim() ||
        (lead.utm_campaign ?? '').trim() ||
        (lead.utm_content ?? '').trim() ||
        (lead.utm_term ?? '').trim() ||
        (lead.landing_url ?? '').trim() ||
        (lead.attribution_label ?? '').trim() ||
        (lead.gclid ?? '').trim() ||
        (lead.fbclid ?? '').trim(),
    );

  const getSourceColor = (source?: string) => {
    const colors = {
      'Email': 'bg-blue-100 text-blue-700',
      'Phone': 'bg-purple-100 text-purple-700',
      'Chat': 'bg-pink-100 text-pink-700',
      'Website': 'bg-green-100 text-green-700',
      'Website form': 'bg-green-100 text-green-700',
      'WhatsApp': 'bg-emerald-100 text-emerald-700',
      'WhatsApp button': 'bg-emerald-100 text-emerald-700',
      'WhatsApp floating click': 'bg-emerald-100 text-emerald-700',
      'Instagram': 'bg-amber-100 text-amber-700'
    };
    const key = resolveApiLeadSourceColorKey(source);
    return colors[key as keyof typeof colors] || colors['Website form'];
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[90vh]">
        <DialogHeader className="flex items-center justify-between border-b pb-4">
          <div>
            <DialogTitle className="text-xl font-semibold">{lead.title}</DialogTitle>
            <p className="text-sm text-muted-foreground mt-1">Lead Details - {lead.ticket_id}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose} className="h-8 w-8 p-0">
            <X className="h-4 w-4" />
          </Button>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Basic Information */}
          <div className="space-y-4">
            <h3 className="text-lg font-medium flex items-center gap-2">
              <User className="h-5 w-5 text-gray-500" />
              Basic Information
            </h3>
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-500">Client Name</label>
                <p className="text-sm font-medium mt-1">{lead.client}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">Category</label>
                <p className="text-sm font-medium mt-1">{lead.category}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">Created By</label>
                <p className="text-sm font-medium mt-1">{normalizeApiLeadCreatedByDisplay(lead.created_by_name) || '—'}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">Web / Property</label>
                <p className="text-sm font-medium mt-1">
                  {formatLeadWebPropertyCell(lead) || '—'}
                </p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">Assignee</label>
                <p className="text-sm font-medium mt-1">{lead.assignee}</p>
              </div>
            </div>
          </div>

          {/* Status Information */}
          <div className="space-y-4">
            <h3 className="text-lg font-medium flex items-center gap-2">
              <Activity className="h-5 w-5 text-gray-500" />
              Status & Priority
            </h3>
            
            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-500">Status</label>
                <div className="mt-1">
                  <Badge className={`${getStatusColor(lead.lead_status?.name || 'Open')} text-xs px-3 py-1 rounded-full font-medium`}>
                    {getLeadStatusDisplayName(lead.lead_status?.name || 'Open')}
                  </Badge>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">FU Priority</label>
                <div className="mt-1">
                  <Badge className={`${getFUPriorityColor(lead.fu_priority)} text-xs px-3 py-1 rounded-full font-medium`}>
                    {lead.fu_priority || 'Medium'}
                  </Badge>
                </div>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">Source</label>
                <div className="mt-1">
                  <Badge className={`${getSourceColor(lead.source)} text-xs px-3 py-1 rounded-full font-medium`}>
                    {normalizeApiLeadSourceDisplay(lead.source)}
                  </Badge>
                </div>
              </div>
            </div>
          </div>

          <LeadCtwaAdInfo lead={lead} />

          {hasAttributionDetail && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-gray-500" />
                Attribution
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {lead.utm_source?.trim() && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">UTM Source</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.utm_source}</p>
                  </div>
                )}
                {lead.utm_campaign?.trim() && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">UTM Campaign</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.utm_campaign}</p>
                  </div>
                )}
                {lead.utm_medium?.trim() && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">UTM Medium</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.utm_medium}</p>
                  </div>
                )}
                {lead.utm_content?.trim() && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">UTM Content</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.utm_content}</p>
                  </div>
                )}
                {lead.utm_term?.trim() && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">UTM Term</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.utm_term}</p>
                  </div>
                )}
                {lead.attribution_label?.trim() && (
                  <div className="sm:col-span-2">
                    <label className="text-sm font-medium text-gray-500">Attribution label</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.attribution_label}</p>
                  </div>
                )}
                {lead.gclid?.trim() && (
                  <div className="sm:col-span-2">
                    <label className="text-sm font-medium text-gray-500">gclid</label>
                    <p className="text-sm font-medium mt-1 break-all font-mono">{lead.gclid}</p>
                  </div>
                )}
                {lead.fbclid?.trim() && (
                  <div className="sm:col-span-2">
                    <label className="text-sm font-medium text-gray-500">fbclid</label>
                    <p className="text-sm font-medium mt-1 break-all font-mono">{lead.fbclid}</p>
                  </div>
                )}
                {lead.landing_url?.trim() && (
                  <div className="sm:col-span-2">
                    <label className="text-sm font-medium text-gray-500">Landing URL</label>
                    <p className="text-sm font-medium mt-1 break-all">{lead.landing_url}</p>
                  </div>
                )}
              </div>
            </div>
          )}

          {(lead._fromLeadMagnet || lead.source === 'Lead Magnet') && (
            <div className="space-y-4">
              <h3 className="text-lg font-medium flex items-center gap-2">
                <Magnet className="h-5 w-5 text-gray-500" />
                Lead Magnet
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {lead._leadMagnetCampaignName && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">Campaign</label>
                    <p className="text-sm font-medium mt-1">{lead._leadMagnetCampaignName}</p>
                  </div>
                )}
                {lead._leadMagnetKeyword && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">Keyword</label>
                    <p className="text-sm font-medium mt-1">{lead._leadMagnetKeyword}</p>
                  </div>
                )}
                {lead._leadMagnetPlatform && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">Platform</label>
                    <p className="text-sm font-medium mt-1 capitalize">{lead._leadMagnetPlatform}</p>
                  </div>
                )}
                {lead._leadMagnetEnrollmentStatus && (
                  <div>
                    <label className="text-sm font-medium text-gray-500">Funnel status</label>
                    <p className="text-sm font-medium mt-1">{lead._leadMagnetEnrollmentStatus.replace(/_/g, ' ')}</p>
                  </div>
                )}
                {(lead._leadMagnetMediaCaption?.trim() || lead._leadMagnetMediaPermalink?.trim()) && (
                  <div className="sm:col-span-2">
                    <label className="text-sm font-medium text-gray-500">Content</label>
                    {lead._leadMagnetMediaCaption?.trim() ? (
                      <p className="text-sm font-medium mt-1 whitespace-pre-line">
                        {lead._leadMagnetMediaCaption}
                      </p>
                    ) : null}
                    {lead._leadMagnetMediaPermalink?.trim() ? (
                      <a
                        href={lead._leadMagnetMediaPermalink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-block text-sm text-primary hover:underline"
                      >
                        View post
                      </a>
                    ) : null}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {lead._leadMagnetConversationId && (
                  <Button variant="outline" size="sm" className="gap-1.5" asChild>
                    <Link to={`/omnichannel/livechat?conversation=${encodeURIComponent(lead._leadMagnetConversationId)}`}>
                      <MessageCircle className="h-4 w-4" />
                      Open Chat
                    </Link>
                  </Button>
                )}
                {lead._leadMagnetCampaignId && (
                  <Button variant="ghost" size="sm" asChild>
                    <Link to={`/digital-marketing/lead-magnet/${lead._leadMagnetCampaignId}/analytics`}>
                      Campaign analytics
                    </Link>
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Follow-up Information */}
          <div className="space-y-4">
            <h3 className="text-lg font-medium flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-gray-500" />
              Follow-up Information
            </h3>
            
            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-500">Total Follow-ups</label>
                <p className="text-sm font-medium mt-1">{lead.followup || 0} follow-ups recorded</p>
              </div>
            </div>
          </div>

          {/* Timestamps */}
          <div className="space-y-4">
            <h3 className="text-lg font-medium flex items-center gap-2">
              <Calendar className="h-5 w-5 text-gray-500" />
              Timeline
            </h3>
            
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-500">Created At</label>
                <p className="text-sm font-medium mt-1">{formatDate(lead.created_at)}</p>
              </div>
              <div>
                <label className="text-sm font-medium text-gray-500">Last Updated</label>
                <p className="text-sm font-medium mt-1">{formatDate(lead.updated_at)}</p>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
