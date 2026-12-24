"""
Keep listening data out of git: a notebook on its way into a commit loses its outputs.
The copy on disk keeps them. .gitattributes names the files; each clone needs this once:

    git config filter.strip-notebook.clean "python3 report/strip_outputs.py"
    git config filter.strip-notebook.smudge cat
    git config filter.strip-notebook.required true

.github/privacy-check.sh fails if a notebook with outputs is tracked anyway.
"""
import json
import sys

notebook = json.loads(sys.stdin.buffer.read().decode("utf-8"))
for cell in notebook["cells"]:
    cell.get("metadata", {}).pop("execution", None)  # when it was run
    if cell["cell_type"] == "code":
        cell["outputs"], cell["execution_count"] = [], None
    cell.pop("attachments", None)  # pasted pictures
sys.stdout.buffer.write((json.dumps(notebook, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
