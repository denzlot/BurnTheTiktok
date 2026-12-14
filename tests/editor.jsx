import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import draft from 'draft-js';

function Composer({ submit }) {
  const [state, set] = useState(() => draft.EditorState.createEmpty());
  const text = state.getCurrentContent().getPlainText();
  return <div data-e2e="dm-new-input-editor">
    <draft.Editor editorState={state} onChange={set} />
    {text && <button data-e2e="dm-new-send-btn" onClick={() => {
      submit(text);
      set(draft.EditorState.createEmpty());
    }}>Send</button>}
  </div>;
}

window.compose = (target, submit) => createRoot(target).render(<Composer submit={submit} />);
