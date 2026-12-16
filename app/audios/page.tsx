import { redirect } from "next/navigation";

// A biblioteca de áudios virou a guia "Áudios" dentro de Automações.
export default function AudiosRedirect() {
  redirect("/automacoes");
}
