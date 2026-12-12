"""Model only the documented GitLab keywords used here; this is not hosted CI lint."""
from __future__ import annotations

import copy
import itertools
import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
INPUT = re.compile(r"\$\[\[\s*inputs\.([a-z_]+)\s*\]\]")
TOKEN = re.compile(r'\s*(\$[A-Z_][A-Z_0-9]*|"(?:\\.|[^"\\])*"|/(?:\\.|[^/\\])*/i?|==|!=|=~|!~|&&|\|\||[()])')
GLOBALS = {"workflow", "stages", "variables", "default", "include"}


def merge(before, after):
    """Apply GitLab extends' reverse deep merge; lists and scalar values replace."""
    result = copy.deepcopy(before)
    for key, value in after.items():
        result[key] = merge(result[key], value) if isinstance(result.get(key), dict) and isinstance(value, dict) else copy.deepcopy(value)
    return result


def interpolate(value, inputs):
    """Resolve each include's own input scope without evaluating shell expressions."""
    if isinstance(value, str):
        return INPUT.sub(lambda found: inputs[found[1]], value)
    if isinstance(value, list):
        return [interpolate(item, inputs) for item in value]
    if isinstance(value, dict):
        return {key: interpolate(item, inputs) for key, item in value.items()}
    return value


def load_config(provided=None, path=None):
    """Parse separate spec/header documents and explicitly forwarded local inputs."""
    header, body = list(yaml.safe_load_all((path or ROOT / ".gitlab-ci.yml").read_text()))
    declared, values = header["spec"]["inputs"], {}
    provided = provided or {}
    if set(provided) - set(declared):
        raise AssertionError("Undeclared CI inputs")
    for name, options in declared.items():
        value = provided.get(name, options.get("default"))
        if options.get("type", "string") != "string" or not isinstance(value, str):
            raise AssertionError("Only declared string inputs are supported by this configuration")
        if "options" in options and value not in options["options"]:
            raise AssertionError("Input is outside its options")
        if "regex" in options and re.fullmatch(options["regex"], value) is None:
            raise AssertionError("Input violates its regex")
        values[name] = value
    rendered = interpolate(body, values)
    result = {}
    for included in rendered.get("include", []):
        if set(included) - {"local", "inputs"} or not included.get("local"):
            raise AssertionError("Review any new nonlocal include behavior explicitly")
        result = merge(result, load_config(included.get("inputs", {}), ROOT / included["local"]))
    return merge(result, rendered)


class Condition:
    """Parse the current comparison/boolean rule subset without Python eval."""

    def __init__(self, expression, environment):
        self.tokens, self.position, self.environment = [], 0, environment
        offset, expression = 0, expression.strip()
        while offset < len(expression):
            found = TOKEN.match(expression, offset)
            if found is None:
                raise AssertionError("Unsupported GitLab rule syntax")
            self.tokens.append(found[1])
            offset = found.end()

    def take(self):
        """Consume exactly one required grammar token."""
        if self.position >= len(self.tokens):
            raise AssertionError("Incomplete GitLab rule")
        token = self.tokens[self.position]
        self.position += 1
        return token

    def peek(self):
        """Inspect the next token without consuming it."""
        return self.tokens[self.position] if self.position < len(self.tokens) else None

    def atom(self):
        """Resolve quoted literals, environment variables or a regex literal."""
        token = self.take()
        if token.startswith("$"):
            return self.environment.get(token[1:], "")
        if token.startswith('"'):
            return json.loads(token)
        if token.startswith("/"):
            end = token.rfind("/")
            return re.compile(token[1:end], re.I if token[end + 1:] == "i" else 0)
        raise AssertionError("Unsupported GitLab rule value")

    def term(self):
        """Compare two values or evaluate one parenthesized expression."""
        if self.peek() == "(":
            self.take()
            value = self.either()
            if self.take() != ")":
                raise AssertionError("Unbalanced GitLab rule")
            return value
        left = self.atom()
        operator = self.peek()
        if operator not in {"==", "!=", "=~", "!~"}:
            return bool(left)
        self.take()
        right = self.atom()
        if operator == "==":
            return left == right
        if operator == "!=":
            return left != right
        if not isinstance(right, re.Pattern):
            raise AssertionError("Review any new non-regex pattern comparison")
        matched = right.search(left) is not None
        return matched if operator == "=~" else not matched

    def both(self):
        """Preserve AND precedence while consuming every branch."""
        value = self.term()
        while self.peek() == "&&":
            self.take()
            right = self.term()
            value = value and right
        return value

    def either(self):
        """Evaluate OR only after complete AND terms."""
        value = self.both()
        while self.peek() == "||":
            self.take()
            right = self.both()
            value = value or right
        return value

    def evaluate(self):
        """Reject trailing syntax instead of silently granting a job."""
        result = self.either()
        if self.position != len(self.tokens):
            raise AssertionError("Unexpected trailing GitLab rule")
        return result


def selected(rules, environment):
    """Honor first matching rule and its explicit never result."""
    if rules is None:
        return True
    for rule in rules:
        if "if" not in rule or Condition(rule["if"], environment).evaluate():
            return rule.get("when") != "never"
    return False


class Graph:
    """Resolve current includes/defaults/extends/rules/matrix/needs and artifact routes."""

    def __init__(self, config, environment):
        self.config, self.jobs, self.groups = config, {}, {}
        self.stages = config["stages"]
        if not selected(config.get("workflow", {}).get("rules"), environment):
            self.edges = {}
            return

        def resolve(name, visited=()):
            if name in visited:
                raise AssertionError("Cyclic extends")
            item, result = config[name], {}
            parents = item.get("extends", [])
            for parent in ([parents] if isinstance(parents, str) else parents):
                result = merge(result, resolve(parent, (*visited, name)))
            return merge(result, {key: value for key, value in item.items() if key != "extends"})

        for name in config:
            if name.startswith(".") or name in GLOBALS:
                continue
            job = resolve(name)
            for key, value in config.get("default", {}).items():
                job.setdefault(key, copy.deepcopy(value))
            if not selected(job.get("rules"), {**environment, **job.get("variables", {})}):
                continue
            matrix = job.get("parallel", {}).get("matrix") if isinstance(job.get("parallel"), dict) else None
            self.groups[name] = []
            variations = [{}]
            if matrix:
                variations = [dict(zip(row, values)) for row in matrix
                              for values in itertools.product(*(value if isinstance(value, list) else [value] for value in row.values()))]
            for variation in variations:
                expanded = name if not matrix else name + ": [" + ", ".join(variation.values()) + "]"
                self.groups[name].append(expanded)
                self.jobs[expanded] = merge(job, {"variables": variation})
        self.edges = {name: self.dependencies(name) for name in self.jobs}
        for name in self.jobs:
            self.ancestors(name)

    def dependencies(self, name):
        """Resolve explicit DAG edges or ordinary prior-stage barriers."""
        job = self.jobs[name]
        if "needs" not in job:
            index = self.stages.index(job["stage"])
            return {other for other, value in self.jobs.items() if self.stages.index(value["stage"]) < index}
        if "dependencies" in job:
            raise AssertionError("Do not combine needs and dependencies")
        result = set()
        for need in job["needs"]:
            details = {"job": need} if isinstance(need, str) else need
            group = self.groups.get(details["job"])
            if group is None:
                if details.get("optional") is True:
                    continue
                raise AssertionError("Missing mandatory dependency: " + details["job"])
            result.update(group)
        return result

    def ancestors(self, name, visited=()):
        """Prove an acyclic transitive dependency relation."""
        if name in visited:
            raise AssertionError("Cyclic job graph")
        result = set(self.edges[name])
        for parent in self.edges[name]:
            result.update(self.ancestors(parent, (*visited, name)))
        return result

    def artifact_sources(self, name):
        """Apply needs:artifacts, explicit dependencies or default earlier-stage download."""
        job = self.jobs[name]
        if "needs" in job:
            allowed = set()
            for need in job["needs"]:
                details = {"job": need} if isinstance(need, str) else need
                if details.get("artifacts", True):
                    allowed.update(self.groups.get(details["job"], []))
            return allowed
        if "dependencies" in job:
            return {child for parent in job["dependencies"] for child in self.groups.get(parent, [])}
        return self.edges[name]
