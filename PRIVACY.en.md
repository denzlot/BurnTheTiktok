# BurnTheTiktok privacy policy

## What leaves your browser

BurnTheTiktok uses the TikTok website in your existing Firefox session. When you load chats or send a message, the extension opens a temporary hidden TikTok tab. The website receives the usual signed-in requests for your inbox and any chats opened. TikTok may mark them as read. During a send, the extension enters your text into the selected chat on TikTok. The site can receive it or save it as a draft even if sending fails. TikTok processes this data under its own policies.

The extension does not send anything to the developer, run analytics or sync your data to other devices. It does not collect your passwords, copy cookies or read past message text. To avoid overwriting a draft it checks the editor, and after sending it looks for changes in the chat interface. A new outgoing item is not proof of delivery.

## What stays in Firefox

- Your current account identifier, selected chat IDs, names, available usernames, Auto recipients, interface language and extension version are saved in this profile. The last valid custom message is saved as you type, even if you never send it. Clearing it restores 🔥.
- To avoid automatic repeats, the extension remembers today's date and the chats where it attempted to send. For each friend it keeps the last confirmed send date and the number of consecutive days. Outdated values are ignored and cleared on the next settings write or background initialization. Removing a friend clears their counter.
- The list of discovered chats stays in session storage while you choose friends. It is cleared on save, refresh, reset or session end. The settings page also requests cleanup when closed. Temporary task details are removed when the task ends. The latest status and diagnostic report are replaced by the next run and cleared on reset or session end. Copying a report is a manual action.
- The extension does not encrypt Firefox extension storage. Anyone with access to this profile may see your selection, saved text and progress. Avoid entering sensitive information.

## Your choices

Auto starts off. If you enable it, opening Firefox or a regular window can send the current saved message to the friends selected when you enabled Auto, at most once per local calendar day through Auto. Editing the message also updates future automatic sends. Manual repeats are possible. Use the Auto switch to stop daily sends.

In settings, “Clear data” removes your account link, friends, saved message, counters, Auto settings and diagnostics. Your language choice remains. Clearing data does not delete TikTok messages or sign you out of TikTok. The extension is disabled in private windows.
