import { MoreHorizontal, Paperclip, Plus, Search, Send, Settings2, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "../../../../shared/components/ConfirmDialog";
import { DocumentViewerDialog } from "../../../../shared/components/DocumentViewerDialog";
import { ReviewExtractedDataDialog } from "../../../../shared/components/ReviewExtractedDataDialog";
import { ReviewFormSubmissionDialog } from "../../../../shared/components/review/ReviewFormSubmissionDialog";
import { SignedDocumentsSection } from "../../../../shared/components/signature/SignedDocumentsSection";
import type { Contract } from "../../../../shared/contracts/types";
import type { ChecklistTemplateId } from "../../../../shared/data";
import { PARTY_ROLE_LABELS } from "../../../../shared/deals/partyLabels";
import { suggestCriteriaForChecklistItem } from "../../../../shared/documents/analysisIntegration";
import { criteriaForParty } from "../../../../shared/documents/types";
import type { DealDTO, PartyDTO } from "../../../../shared/services/deal.service";
import { documentService } from "../../../../shared/services/document.service";
import { Button } from "../../../../shared/ui/button";
import { Input } from "../../../../shared/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../../shared/ui/dropdown-menu";
import { ChecklistConfigSheet } from "./documentation/ChecklistConfigSheet";
import { ChecklistItemRow } from "./documentation/ChecklistItemRow";
import { ChecklistLibraryPickerPanel, DealDocumentsSection } from "./documentation/ChecklistLibraryAndDealDocs";
import { ChecklistRejectionDialog } from "./documentation/ChecklistRejectionDialog";
import { BatchRequestDialog, SolicitChecklistDialog } from "./documentation/ChecklistSolicitDialogs";
import { DocumentationEmptyState } from "./documentation/DocumentationEmptyState";
import { DocumentationSummary } from "./documentation/DocumentationSummary";
import { PartyGroup } from "./documentation/PartyGroup";
import { PendingReviewsQueue } from "./documentation/PendingReviewsQueue";
import { useDocumentationTab } from "./documentation/useDocumentationTab";
import {
  canRequestChecklistItem,
  isGuaranteeConflictItem,
  sortChecklistItemsForReview,
} from "./documentation/documentationUtils";
import type { NavigateEsteiraTab } from "./tabs";

/** Aba de Documentação e conferência de documentos na Esteira Digital. */
export function DocumentationTab({
  dealDetails,
  latestContract,
  onGoToTab,
}: {
  dealDetails: DealDTO | null;
  latestContract?: Contract | null;
  onGoToTab?: NavigateEsteiraTab;
}) {
  const vm = useDocumentationTab(dealDetails);
  if (!vm.activeScope) return null;

  const { requests } = vm;

  return (
    <div className="space-y-4">
      {dealDetails?.type === "RENT" &&
        vm.activeGuarantee &&
        vm.activeGuaranteeLabel &&
        vm.missingGuaranteeDocs.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <ShieldCheck className="size-4 shrink-0 text-primary" />
              <p className="min-w-0 text-xs text-foreground">
                <strong>{vm.activeGuaranteeLabel}:</strong>{" "}
                {vm.missingGuaranteeDocs.length === 1
                  ? "falta 1 documento sugerido para esta garantia."
                  : `faltam ${vm.missingGuaranteeDocs.length} documentos sugeridos para esta garantia.`}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              loading={vm.applyingGuaranteeDocs}
              onClick={() => void vm.handleApplyGuaranteeDocs()}
              className="h-8 shrink-0 bg-card"
            >
              Adicionar {vm.missingGuaranteeDocs.length === 1 ? "item" : `${vm.missingGuaranteeDocs.length} itens`}
            </Button>
          </div>
        )}

      {vm.checklist.length === 0 ? (
        <DocumentationEmptyState
          dealId={vm.dealId}
          dealType={dealDetails?.type}
          parties={vm.parties}
          isMultiParty={vm.isMultiParty}
          templates={vm.templates}
          emptyTargetPartyId={vm.emptyTargetPartyId}
          onSelectTargetPartyId={vm.setEmptyTargetPartyId}
          onInitChecklist={(id, tplId) => void vm.initDealChecklist(id, tplId as ChecklistTemplateId)}
          onApplyTemplate={(tplId, partyId, mode) => void vm.applyTemplate(tplId, partyId, mode)}
          onOpenConfig={vm.openConfig}
          onCreateCustom={(partyId) => {
            vm.openConfig(partyId);
            vm.setIsAddingItem(true);
          }}
          onGoToParties={onGoToTab ? () => onGoToTab("partes") : undefined}
        />
      ) : (
        <>
          <DocumentationSummary
            checklist={vm.checklist}
            partiesCount={Math.max(vm.parties.length, 1)}
            requestableTotal={vm.requestableTotal}
            activeFilter={vm.statusFilter}
            dueDiligenceApproved={(dealDetails?.due_diligence?.status ?? "").toUpperCase() === "APPROVED"}
            onFilter={vm.setStatusFilter}
            onBatch={() => requests.openBatchRequest()}
            onGoToAnalysis={onGoToTab ? () => onGoToTab("analise") : undefined}
            onGoToSignature={onGoToTab ? () => onGoToTab("contrato") : undefined}
          />

          <PendingReviewsQueue
            groups={vm.visibleReviewGroups}
            counts={vm.reviewCounts}
            filter={vm.reviewFilter}
            onFilter={vm.setReviewFilter}
            onReviewOcr={(item) => {
              if (item.document && item.party) {
                vm.setReview({ party: item.party, document: item.document, item: item.item });
              }
            }}
            onReviewForm={(item) => {
              if (item.party && item.item) {
                vm.setFormReview({ party: item.party, item: item.item });
              }
            }}
            onReprocessOcr={async (item) => {
              if (!item.document) return;
              try {
                await documentService.reExtract(item.document.id);
                toast.success("OCR reenfileirado. A revisão será atualizada quando terminar.");
                await vm.refreshExtractionDocs();
              } catch {
                toast.error("Não foi possível reenfileirar o OCR.");
              }
            }}
          />

          {vm.review && (
            <ReviewExtractedDataDialog
              open={!!vm.review}
              onOpenChange={(o) => {
                if (!o) vm.setReview(null);
              }}
              dealId={vm.dealId}
              party={vm.review.party}
              document={vm.review.document}
              extraction={vm.review.document.extraction}
              item={vm.review.item}
              suggestedAnalysisCriterion={
                vm.review.item
                  ? suggestCriteriaForChecklistItem(
                      vm.review.item,
                      criteriaForParty(vm.review.party),
                    )[0] ?? null
                  : null
              }
              onLinkToAnalysis={
                vm.review.item && vm.review.party
                  ? (criterion) =>
                      vm.linkItemToAnalysis(vm.review!.item!, vm.review!.party.id, criterion, vm.review!.document)
                  : undefined
              }
              onApprove={
                vm.review.item && vm.canValidateDocuments
                  ? async () => {
                      await vm.updateChecklistItemStatus(vm.dealId, vm.review!.item!.id, "approved");
                      toast.success("Documento aprovado.");
                      await vm.refreshExtractionDocs();
                      try {
                        await vm.fetchDealById(vm.dealId);
                      } catch {
                        /* refresh best-effort */
                      }
                    }
                  : undefined
              }
              onRequestCorrection={
                vm.review.item && vm.canValidateDocuments
                  ? async (reason) => {
                      await vm.updateChecklistItemStatus(vm.dealId, vm.review!.item!.id, "rejected", reason);
                      toast.success("Correção solicitada ao cliente.");
                      await vm.refreshExtractionDocs();
                      try {
                        await vm.fetchDealById(vm.dealId);
                      } catch {
                        /* refresh best-effort */
                      }
                    }
                  : undefined
              }
              onReprocess={async () => {
                if (!vm.review?.document) return;
                await documentService.reExtract(vm.review.document.id);
                toast.success("Extração de IA reenfileirada.");
                vm.setReview(null);
                await vm.refreshExtractionDocs();
              }}
              onApplied={async () => {
                toast.success("Dados aplicados à parte.");
                await vm.refreshExtractionDocs();
                try {
                  await vm.fetchDealById(vm.dealId);
                } catch {
                  /* refresh best-effort */
                }
              }}
            />
          )}

          {vm.formReview && (
            <ReviewFormSubmissionDialog
              open={!!vm.formReview}
              onOpenChange={(o) => {
                if (!o) vm.setFormReview(null);
              }}
              dealId={vm.dealId}
              party={vm.formReview.party}
              item={vm.formReview.item}
              onReviewed={async () => {
                toast.success("Formulário revisado.");
                vm.setFormReview(null);
                await vm.fetchDealById(vm.dealId);
                await vm.refreshExtractionDocs();
              }}
            />
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h3 className="text-title font-bold text-foreground">Checklist por parte</h3>
              <p className="text-caption text-muted-foreground">
                Acompanhe o envio e a conferência de cada parte.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={vm.search}
                  onChange={(e) => vm.setSearch(e.target.value)}
                  placeholder="Buscar documento…"
                  aria-label="Buscar documento no checklist"
                  className="h-9 w-full bg-card pl-8 text-xs sm:w-52"
                />
              </div>
              <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => vm.openConfig()}>
                <Settings2 className="h-3.5 w-3.5" /> Configurar pacotes
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {vm.groups.map((group) => {
              const visible = sortChecklistItemsForReview(
                group.items.filter((item) => vm.statusMatches(item) && vm.searchMatches(item)),
              );
              if ((vm.statusFilter !== "all" || vm.search.trim()) && visible.length === 0) return null;
              const approved = group.items.filter((item) => item.status === "approved").length;
              const uploaded = group.items.filter((item) => item.status === "uploaded").length;
              const solicited = group.items.filter((item) => item.status === "pending" && !!item.solicited).length;
              const rejected = group.items.filter((item) => item.status === "rejected").length;
              const required = group.items.filter((item) => item.required).length;
              const requiredApproved = group.items.filter((item) => item.required && item.status === "approved").length;
              const requestable = group.items.filter((item) => canRequestChecklistItem(item, vm.hasParties)).length;

              return (
                <PartyGroup
                  key={group.key}
                  avatar={group.avatar}
                  title={group.title}
                  subtitle={group.subtitle}
                  total={group.items.length}
                  approved={approved}
                  uploaded={uploaded}
                  solicited={solicited}
                  rejected={rejected}
                  required={required}
                  requiredApproved={requiredApproved}
                  defaultOpen={group.items.length > 0 && group.items.some((item) => item.status !== "approved")}
                  forceOpen={vm.statusFilter !== "all" || !!vm.search.trim()}
                  onAddEmpty={group.items.length === 0 ? () => vm.openAddItemFor(group.partyId) : undefined}
                  actions={
                    <>
                      {requestable > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 gap-1 border-primary/20 bg-primary/10 text-xs font-bold text-primary hover:bg-primary/15 hover:text-primary"
                          onClick={() => requests.openBatchRequest(group.partyId)}
                        >
                          <Send className="h-3.5 w-3.5" /> Solicitar {requestable}
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            aria-label={`Ações de ${group.title}`}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onSelect={() => vm.openConfig(group.partyId)}>
                            <Settings2 className="mr-2 h-4 w-4" /> Configurar pacotes
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => vm.openAddItemFor(group.partyId)}>
                            <Plus className="mr-2 h-4 w-4" /> Adicionar documento
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              vm.setSelectedPartyId(group.partyId);
                              vm.setOpenPicker(true);
                            }}
                          >
                            <Paperclip className="mr-2 h-4 w-4" /> Selecionar da biblioteca
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-status-critical"
                            onSelect={() => vm.setConfirmAction({ kind: "clear", partyId: group.partyId || null })}
                          >
                            <Trash2 className="mr-2 h-4 w-4" /> Limpar checklist
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </>
                  }
                >
                  {visible.length === 0 ? (
                    <p className="py-3 text-xs text-muted-foreground">Nenhum documento neste escopo.</p>
                  ) : (
                    visible.map((item) => {
                      const linkedDocument = item.requestMode === "form" ? undefined : vm.findLinkedDocument(item);
                      const extractionProcessing =
                        !!linkedDocument &&
                        (!!vm.extractionBusy[linkedDocument.id] ||
                          linkedDocument.extraction_status === "pending" ||
                          linkedDocument.extraction_status === "processing");
                      const extractionReady =
                        !!linkedDocument &&
                        linkedDocument.extraction_status === "completed" &&
                        (linkedDocument.extraction?.fields?.length ?? 0) > 0;
                      const partyLabel = item.partyId
                        ? `${PARTY_ROLE_LABELS[vm.partyRoleById[item.partyId] as PartyDTO["role"]] ?? vm.partyRoleById[item.partyId]} — ${vm.partyNameById[item.partyId] ?? item.partyId}`
                        : null;
                      const itemParty = item.partyId ? vm.parties.find((p) => p.id === item.partyId) : undefined;
                      const suggestedCriterion = itemParty
                        ? suggestCriteriaForChecklistItem(item, criteriaForParty(itemParty))[0] ?? null
                        : null;
                      const guaranteeConflictLabel =
                        vm.activeGuaranteeLabel && isGuaranteeConflictItem(item, vm.activeGuarantee?.type)
                          ? vm.activeGuaranteeLabel
                          : null;

                      return (
                        <ChecklistItemRow
                          key={item.id}
                          item={item}
                          partyLabel={partyLabel}
                          showPartyLabel={false}
                          guaranteeConflictLabel={guaranteeConflictLabel}
                          linkedDocument={linkedDocument}
                          suggestedCriterion={suggestedCriterion}
                          extractionProcessing={extractionProcessing}
                          extractionReady={extractionReady}
                          canValidateDocuments={vm.canValidateDocuments}
                          onOpenFile={() => vm.openChecklistItemFile(item)}
                          onOpenReview={() => void vm.openDocumentReview(item)}
                          onOpenFormReview={() => vm.openFormReview(item)}
                          onLinkToAnalysis={
                            item.partyId
                              ? (criterion) =>
                                  void vm.linkItemToAnalysis(item, item.partyId!, criterion, linkedDocument).catch(() => {})
                              : undefined
                          }
                          onApprove={() => {
                            void vm.updateChecklistItemStatus(vm.dealId, item.id, "approved")
                              .then(() => toast.success(`"${item.name}" aprovado.`))
                              .catch(() => {});
                          }}
                          onReject={() =>
                            requests.setRejectingItem({
                              id: item.id,
                              name: item.name,
                              partyLabel,
                            })
                          }
                          onSolicit={() => requests.openSolicitDialog(item)}
                          onRemove={() =>
                            vm.setConfirmAction({ kind: "remove-item", itemId: item.id, itemName: item.name })
                          }
                        />
                      );
                    })
                  )}
                </PartyGroup>
              );
            })}

            {vm.visibleCount === 0 && (
              <div className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
                Nenhum documento encontrado com esses filtros.
              </div>
            )}
          </div>
        </>
      )}

      <SignedDocumentsSection contract={latestContract ?? null} title="Contrato assinado" />
      <DealDocumentsSection dealId={vm.dealId} />

      <ChecklistLibraryPickerPanel
        open={vm.openPicker}
        onClose={() => vm.setOpenPicker(false)}
        selectedPartyId={vm.selectedPartyId}
        targetLabel={vm.activeScope.title}
        templates={vm.templates}
        pickerQuery={vm.pickerQuery}
        onPickerQueryChange={vm.setPickerQuery}
        pickerSelected={vm.pickerSelected}
        onPickerSelectedChange={vm.setPickerSelected}
        onCancel={() => {
          vm.setPickerSelected({});
          vm.setPickerQuery("");
          vm.setOpenPicker(false);
        }}
        onApply={() => void vm.applyPickerSelection()}
      />

      <ChecklistConfigSheet
        open={vm.configOpen}
        onOpenChange={vm.setConfigOpen}
        dealType={dealDetails?.type}
        scopes={vm.configScopes}
        activeScope={vm.activeScope}
        selectedPartyId={vm.selectedPartyId}
        onSelectPartyId={vm.setSelectedPartyId}
        templates={vm.templates}
        isAddingItem={vm.isAddingItem}
        onSetAddingItem={vm.setIsAddingItem}
        newItemName={vm.newItemName}
        onNewItemNameChange={vm.setNewItemName}
        newItemCategory={vm.newItemCategory}
        onNewItemCategoryChange={vm.setNewItemCategory}
        newItemRequired={vm.newItemRequired}
        onNewItemRequiredChange={vm.setNewItemRequired}
        newItemMode={vm.newItemMode}
        onNewItemModeChange={vm.setNewItemMode}
        addAndSolicitAllParties={vm.addAndSolicitAllParties}
        onAddAndSolicitAllPartiesChange={vm.setAddAndSolicitAllParties}
        partiesCount={vm.parties.length}
        onAddItem={() => void vm.handleAddItem()}
        onOpenPicker={() => vm.setOpenPicker(true)}
        onApplyTemplate={vm.applyTemplate}
        onConfirmAction={vm.setConfirmAction}
      />

      <ConfirmDialog
        open={!!vm.confirmAction}
        title={
          vm.confirmAction?.kind === "replace"
            ? "Substituir checklist"
            : vm.confirmAction?.kind === "remove-item"
              ? "Remover item do checklist"
              : "Limpar checklist"
        }
        description={
          vm.confirmAction?.kind === "replace"
            ? "Isso vai remover os documentos atuais desse escopo e aplicar o novo modelo."
            : vm.confirmAction?.kind === "remove-item"
              ? `Remover "${vm.confirmAction.itemName}" deste checklist? Esta ação não pode ser desfeita.`
              : "Isso vai remover os documentos atuais desse escopo."
        }
        confirmLabel={
          vm.confirmAction?.kind === "replace"
            ? "Substituir"
            : vm.confirmAction?.kind === "remove-item"
              ? "Remover"
              : "Limpar"
        }
        cancelLabel="Cancelar"
        variant={vm.confirmAction?.kind === "replace" ? "warning" : "danger"}
        onCancel={() => vm.setConfirmAction(null)}
        onConfirm={() => void vm.executeConfirmAction()}
      />

      {vm.viewer && (
        <DocumentViewerDialog
          open={!!vm.viewer}
          onOpenChange={(o) => !o && vm.setViewer(null)}
          url={vm.viewer.url}
          title={vm.viewer.title}
        />
      )}

      <SolicitChecklistDialog
        open={!!requests.requesting}
        itemName={requests.requesting?.itemName}
        sourceIsGeneral={requests.requesting?.sourceIsGeneral}
        targetMode={requests.solicitTargetMode}
        onTargetModeChange={requests.setSolicitTargetMode}
        selectedPartyIds={requests.solicitTargetPartyIds}
        onSelectedPartyIdsChange={requests.setSolicitTargetPartyIds}
        partyId={requests.requesting?.partyId}
        parties={vm.parties}
        requestedMode={requests.requestedMode}
        onRequestedModeChange={requests.setRequestedMode}
        onPartyChange={(nextPartyId) =>
          requests.setRequesting((r) => (r ? { ...r, partyId: nextPartyId } : r))
        }
        requestedBase={requests.requestedBase}
        onRequestedBaseChange={requests.setRequestedBase}
        requestedCustom={requests.requestedCustom}
        onRequestedCustomChange={requests.setRequestedCustom}
        showAdvancedKey={requests.showAdvancedKey}
        onShowAdvancedKeyChange={requests.setShowAdvancedKey}
        submitting={requests.solicitSubmitting}
        onClose={() => requests.setRequesting(null)}
        onConfirm={requests.confirmSolicit}
        onGoToParties={
          onGoToTab
            ? () => {
                requests.setRequesting(null);
                onGoToTab("partes");
              }
            : undefined
        }
      />

      <BatchRequestDialog
        batchRequest={requests.batchRequest}
        parties={vm.parties}
        partyNameById={vm.partyNameById}
        onClose={() => requests.setBatchRequest(null)}
        onConfirm={requests.confirmBatchRequest}
      />

      <ChecklistRejectionDialog
        open={!!requests.rejectingItem}
        itemName={requests.rejectingItem?.name ?? ""}
        partyLabel={requests.rejectingItem?.partyLabel}
        submitting={requests.rejectingBusy}
        onClose={() => requests.setRejectingItem(null)}
        onConfirm={requests.handleRejectConfirm}
      />
    </div>
  );
}
