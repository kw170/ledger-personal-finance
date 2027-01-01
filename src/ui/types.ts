import type { Change } from "@/lib/actions";
import type { Note, State } from "@/lib/model";

export type DialogRequest = {
  type: "transaction" | "budget" | "category" | "rule" | "fund" | "fundEntry" | "fundHistory" | "allocation" | "paystub" |
    "template" | "paycheckEstimate" | "note" | "account" | "balance" | "import" | "export" | "limits" | "reset" | "income" | "taxes";
  id?: string;
  target?: Note["target"];
  targetId?: string;
  title?: string;
};
export type ViewProps = {
  state: State; date: string; month: string; open: (request: DialogRequest) => void;
  save: (changes: Change[], message?: string) => Promise<void>;
  run: (work: () => void | Promise<void>) => void;
};
