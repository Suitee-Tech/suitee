import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Button } from "../ui/button";

export type SuiteeAction = {
  id?: string;
  title: string;
  description?: string;
  primary_label?: string;
  secondary_label?: string;
  confirm_message?: string;
  prefill?: string;
};

type Props = {
  action: SuiteeAction;
  onPrimary: (action: SuiteeAction) => void;
  onSecondary?: (action: SuiteeAction) => void;
};

export function ActionCard({ action, onPrimary, onSecondary }: Props) {
  return (
    <Card className="border-primary/20 bg-primary/[0.03]">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm">{action.title}</CardTitle>
      </CardHeader>
      {(action.description || "").trim() !== "" && (
        <CardContent className="pt-0 text-sm text-muted-foreground">
          {action.description}
        </CardContent>
      )}
      <CardFooter className="gap-2">
        <Button onClick={() => onPrimary(action)} size="sm">
          {action.primary_label || "Executar"}
        </Button>
        {onSecondary && (
          <Button onClick={() => onSecondary(action)} size="sm" variant="outline">
            {action.secondary_label || "Editar"}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

