"use client";

import { useEffect, useRef } from "react";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { pt } from "@blocknote/core/locales";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

// Editor de blocos estilo Notion (WYSIWYG, menu "/"). Guarda em Markdown pra
// ficar compatível com o leitor (react-markdown) e o resto do CRM.
export function NotionEditor({ initialMarkdown, onChange }: { initialMarkdown: string; onChange: (md: string) => void }) {
  const editor = useCreateBlockNote({ dictionary: pt });
  const loaded = useRef(false);

  // Importa o Markdown salvo → blocos, uma vez.
  useEffect(() => {
    let alive = true;
    (async () => {
      const blocks = await editor.tryParseMarkdownToBlocks(initialMarkdown || "");
      if (alive && blocks?.length) editor.replaceBlocks(editor.document, blocks);
      loaded.current = true;
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  return (
    <div className="notion-host h-full min-h-0 overflow-y-auto rounded-md border border-zinc-800 bg-[#0f1218] py-4">
      <BlockNoteView
        editor={editor}
        theme="dark"
        onChange={async () => {
          if (!loaded.current) return; // ignora o disparo do import inicial
          const md = await editor.blocksToMarkdownLossy(editor.document);
          onChange(md);
        }}
      />
      <style jsx global>{`
        .notion-host .bn-container, .notion-host .bn-editor { background: transparent; }
        .notion-host [class*="mantine-"] { --mantine-color-body: transparent; }
        .notion-host .bn-editor { padding-inline: 8px; }
      `}</style>
    </div>
  );
}
