import test from "node:test";
import assert from "node:assert/strict";
import { NoteAliases } from "../src/note-aliases.ts";

test("autosave rename alias is released so a new Untitled.md is never redirected", () => {
  const aliases = new NoteAliases();
  aliases.follow("Untitled.md", "Project.md");
  assert.equal(aliases.resolve("Untitled.md"), "Project.md");
  assert.equal(aliases.resolve("Project.md"), "Project.md");

  aliases.release("Untitled.md", "Project.md");
  assert.equal(aliases.resolve("Untitled.md"), "Untitled.md");
  assert.equal(aliases.resolve("Project.md"), "Project.md");

  // Creating a fresh note with the old name drops any stale alias directly.
  aliases.follow("Untitled.md", "Project.md");
  aliases.forget("Untitled.md");
  assert.equal(aliases.resolve("Untitled.md"), "Untitled.md");
  assert.equal(aliases.resolve("Project.md"), "Project.md");
});

test("release only removes an alias that still points at the expected name", () => {
  const aliases = new NoteAliases();
  aliases.follow("Untitled.md", "First.md");
  aliases.follow("Untitled.md", "Second.md");
  aliases.release("Untitled.md", "First.md");
  assert.equal(aliases.resolve("Untitled.md"), "Second.md");
  aliases.discard("Second.md");
  assert.equal(aliases.resolve("Untitled.md"), "Untitled.md");
});
