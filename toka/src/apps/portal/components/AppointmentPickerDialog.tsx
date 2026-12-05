import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { addDays, startOfDay } from "date-fns";

import {
  Dialog,
  DialogContent,
} from "../../../shared/ui/dialog";
import {
  addMinutesToTime,
  buildDefaultAppointmentValues,
  timeToMinutes,
  appointmentDurationLabel,
  type AppointmentDraft,
} from "./AppointmentPickerDialog.utils";
import { schema, type SubmissionState } from "./appointment/appointmentSchema";
import { AppointmentSuccessView } from "./appointment/AppointmentSuccessView";
import { AppointmentFormBody } from "./appointment/AppointmentFormBody";

export type AppointmentPickerValues = AppointmentDraft;

// ---------------------------------------------------------------------------
// AppointmentPickerDialog
// ---------------------------------------------------------------------------

export function AppointmentPickerDialog({
  open,
  onOpenChange,
  onSubmit,
  propertyLabel,
  defaultValues,
  mode = "create",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: AppointmentPickerValues) => void | Promise<void>;
  propertyLabel?: string;
  defaultValues?: AppointmentPickerValues;
  mode?: "create" | "reschedule";
}) {
  const initialValues = useMemo(() => buildDefaultAppointmentValues(), []);
  const [referenceNow, setReferenceNow] = useState(() => new Date());
  const [visibleMonth, setVisibleMonth] = useState<Date | null>(null);
  const [submissionState, setSubmissionState] = useState<SubmissionState>("editing");
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submittedValues, setSubmittedValues] = useState<AppointmentPickerValues | null>(null);
  const submissionLockRef = useRef(false);
  const endTimeWasEditedRef = useRef(false);

  const {
    handleSubmit,
    formState: { errors, isSubmitting },
    register,
    reset,
    setValue,
    watch,
  } = useForm<AppointmentPickerValues>({
    resolver: zodResolver(schema),
    defaultValues: initialValues,
    mode: "onTouched",
    reValidateMode: "onChange",
  });

  const date = watch("date");
  const startTime = watch("startTime");
  const endTime = watch("endTime");
  const note = watch("note") ?? "";

  useEffect(() => {
    if (!open) return;

    const now = new Date();
    setReferenceNow(now);
    reset(defaultValues ?? buildDefaultAppointmentValues(now));
    setVisibleMonth(null);
    setSubmissionState("editing");
    setSubmissionError(null);
    setSubmittedValues(null);
    submissionLockRef.current = false;
    endTimeWasEditedRef.current = false;
  }, [open, reset, defaultValues]);

  const quickDates = useMemo(() => {
    const today = startOfDay(referenceNow);
    return [
      { label: "Hoje", date: today },
      { label: "Amanhã", date: addDays(today, 1) },
    ];
  }, [referenceNow]);

  const startMinutes = timeToMinutes(startTime);
  const endMinutes = timeToMinutes(endTime);
  const hasInvalidRange = startMinutes !== null && endMinutes !== null && endMinutes <= startMinutes;
  const durationLabel = appointmentDurationLabel(startTime, endTime);

  const clearSubmissionFeedback = () => {
    if (submissionError) setSubmissionError(null);
  };

  const selectDate = (selectedDate: Date) => {
    const day = startOfDay(selectedDate);
    setValue("date", day, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
    setVisibleMonth(day);
    clearSubmissionFeedback();
  };

  const selectQuickTime = (selectedStart: string) => {
    const suggestedEnd = addMinutesToTime(selectedStart, 60);
    setValue("startTime", selectedStart, {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
    if (suggestedEnd) {
      setValue("endTime", suggestedEnd, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    }
    endTimeWasEditedRef.current = false;
    clearSubmissionFeedback();
  };

  const startTimeField = register("startTime", {
    setValueAs: (value) => (typeof value === "string" ? value : ""),
    onChange: (event) => {
      clearSubmissionFeedback();
      if (endTimeWasEditedRef.current) return;
      const suggestedEnd = addMinutesToTime(event.target.value, 60);
      if (suggestedEnd) {
        setValue("endTime", suggestedEnd, { shouldValidate: true });
      }
    },
  });

  const endTimeField = register("endTime", {
    setValueAs: (value) => (typeof value === "string" ? value : ""),
    onChange: () => {
      endTimeWasEditedRef.current = true;
      clearSubmissionFeedback();
    },
  });

  const noteField = register("note", {
    onChange: clearSubmissionFeedback,
  });

  const submit = async (values: AppointmentPickerValues) => {
    if (submissionLockRef.current) return;
    submissionLockRef.current = true;
    setSubmissionError(null);

    const normalizedValues: AppointmentPickerValues = {
      ...values,
      date: new Date(values.date),
      note: values.note?.trim() || undefined,
    };

    try {
      await onSubmit(normalizedValues);
      setSubmittedValues(normalizedValues);
      setSubmissionState("success");
    } catch (err) {
      setSubmissionError(
        err instanceof Error
          ? err.message
          : mode === "reschedule"
            ? "Não foi possível alterar o horário. Tente novamente."
            : "Não foi possível enviar sua solicitação. Confira sua conexão e tente novamente.",
      );
    } finally {
      submissionLockRef.current = false;
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && submissionLockRef.current) return;
    onOpenChange(nextOpen);
  };

  const finish = () => {
    submissionLockRef.current = false;
    onOpenChange(false);
  };

  const preventDismissWhileSubmitting = (event: Event) => {
    if (submissionLockRef.current) event.preventDefault();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="flex max-h-[calc(100dvh-1rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[660px]"
        onEscapeKeyDown={preventDismissWhileSubmitting}
        onPointerDownOutside={preventDismissWhileSubmitting}
      >
        {submissionState === "success" && submittedValues ? (
          <AppointmentSuccessView
            mode={mode}
            submittedValues={submittedValues}
            propertyLabel={propertyLabel}
            onFinish={finish}
          />
        ) : (
          <AppointmentFormBody
            mode={mode}
            propertyLabel={propertyLabel}
            date={date}
            startTime={startTime}
            endTime={endTime}
            note={note}
            errors={errors}
            isSubmitting={isSubmitting}
            hasInvalidRange={hasInvalidRange}
            durationLabel={durationLabel ?? ""}
            quickDates={quickDates}
            referenceNow={referenceNow}
            visibleMonth={visibleMonth}
            submissionError={submissionError}
            startTimeField={startTimeField}
            endTimeField={endTimeField}
            noteField={noteField}
            onSelectDate={selectDate}
            onSelectQuickTime={selectQuickTime}
            onMonthChange={setVisibleMonth}
            onCancel={() => handleOpenChange(false)}
            onSubmit={handleSubmit(submit)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
