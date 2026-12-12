"""Verify the effective local GitLab job graph and required artifact/runtime contracts."""
import fnmatch
import sys
import unittest
from pathlib import Path

import yaml

TESTS = Path(__file__).resolve().parent
if str(TESTS) not in sys.path:
    sys.path.insert(0, str(TESTS))
from ci_graph_support import Condition, Graph, ROOT, load_config

SOURCE_JOBS = {"source_checks", "native_sqlite", "native_php_compatibility: [8.3]",
               "native_php_compatibility: [8.5]", "native_postgresql", "native_mariadb", "docker_review"}


def context(*, source="pipeline", branch="", tag="v0.1.6", protected=True):
    """Provide explicit fictional CI metadata for one supported pipeline scenario."""
    return {"CI_PIPELINE_SOURCE": source, "CI_COMMIT_BRANCH": branch, "CI_DEFAULT_BRANCH": "main",
            "CI_COMMIT_TAG": tag, "CI_COMMIT_REF_PROTECTED": "true" if protected else "false"}


def configuration(action="release-and-update"):
    """Use non-default values to exercise include-input forwarding, not just defaults."""
    return load_config({"action": action, "release_version": "0.1.6", "previous_version": "0.1.4",
                        "expected_commit": "2" * 40, "release_request": "r123-456-fixture"})


def script(job):
    """Read the actual inherited script in execution order."""
    return "\n".join(job["script"])


class GitLabOrchestrationTests(unittest.TestCase):
    """Check current documented YAML semantics without claiming GitLab hosted lint."""

    def assert_artifact(self, graph, job, producer, path):
        """Require both the producing job edge and a declared upload path."""
        self.assertIn(producer, graph.artifact_sources(job), (job, producer, path))
        patterns = graph.jobs[producer].get("artifacts", {}).get("paths", [])
        self.assertTrue(any(path.startswith(item) if item.endswith("/") else fnmatch.fnmatchcase(path, item)
                            for item in patterns), (producer, path, patterns))

    def assert_release_graph(self, graph, production):
        """Make every verification gate and acceptance a required publication/update ancestor."""
        self.assertEqual(set(graph.jobs) & {"prepare_release", "follow_full_release"}, set())
        self.assertTrue(SOURCE_JOBS | {"release_preflight"} <= graph.ancestors("sign_release"))
        self.assertIn("sign_release", graph.ancestors("publish_appstore"))
        self.assertTrue({"native_sqlite", "source_checks"} <= graph.ancestors("publish_appstore"))
        self.assertIn("publish_appstore", graph.ancestors("verify_store_installation"))
        self.assertIn("publish_appstore", graph.ancestors("verify_store_upgrade"))
        if production:
            self.assertIn("production_preflight", graph.ancestors("publish_appstore"))
            self.assertTrue({"publish_appstore", "verify_store_installation", "verify_store_upgrade",
                             "production_preflight"} <= graph.ancestors("update_nextcloud"))
        else:
            self.assertNotIn("production_preflight", graph.jobs)
            self.assertNotIn("update_nextcloud", graph.jobs)
        self.assertEqual(graph.ancestors("release_summary"), set(graph.jobs) - {"release_summary"})
        self.assertEqual(graph.jobs["release_summary"]["when"], "always")
        self.assertTrue(all(job.get("allow_failure", False) is False for job in graph.jobs.values()))

    def test_verify_branch_runs_all_source_native_browser_and_docker_evidence_only(self):
        graph = Graph(configuration("verify"), context(source="push", branch="feature/fixture", tag="", protected=False))
        self.assertEqual(set(graph.jobs), SOURCE_JOBS | {"release_summary"})
        for name in SOURCE_JOBS - {"source_checks", "docker_review"}:
            self.assertIn("source_checks", graph.ancestors(name))
        native = script(graph.jobs["native_sqlite"])
        self.assertIn("scripts/ci-browser.py", native)
        self.assertLess(native.index("scripts/ci-native.py"), native.index("scripts/ci-browser.py"))
        self.assertLess(native.index("playwright install --with-deps chromium"), native.index("scripts/ci-browser.py"))
        self.assertIn('if [ "verify" != "verify" ]; then', native)
        self.assertEqual(graph.ancestors("release_summary"), SOURCE_JOBS)

    def test_default_branch_release_requests_only_prepare_and_follow_exact_tag(self):
        for action in ("release", "release-and-update"):
            with self.subTest(action=action):
                graph = Graph(configuration(action), context(source="web", branch="main", tag=""))
                self.assertEqual(set(graph.jobs), {"prepare_release", "follow_full_release"})
                self.assertEqual(graph.edges["follow_full_release"], {"prepare_release"})
                prepare, follow = graph.jobs["prepare_release"], graph.jobs["follow_full_release"]
                self.assertIn('--version "0.1.6" --publish', script(prepare))
                self.assertLess(script(prepare).index("configuration --preparation"), script(prepare).index("--publish"))
                self.assertIn('--action "' + action + '" --previous-version "0.1.4"', script(follow))
                self.assertIn("--preparation artifacts/release-preparation.json", script(follow))
                self.assertNotIn("trigger", follow)
                self.assertEqual(follow["before_script"], [])
                self.assertEqual(follow["resource_group"], "full-release-sequence")
                self.assert_artifact(graph, "follow_full_release", "prepare_release", "artifacts/release-preparation.json")

    def test_protected_tag_release_requires_every_gate_without_production(self):
        for source in ("pipeline", "web"):
            graph = Graph(configuration("release"), context(source=source))
            self.assert_release_graph(graph, False)
            self.assertIn('--expected-commit "' + "2" * 40 + '"', script(graph.jobs["release_preflight"]))
            self.assertIn('--previous-version "0.1.4"', script(graph.jobs["native_sqlite"]))
            self.assertIn('--previous-version "0.1.4"', script(graph.jobs["verify_store_upgrade"]))

    def test_protected_tag_full_update_requires_preflight_before_publication_and_both_acceptances(self):
        graph = Graph(configuration(), context())
        self.assert_release_graph(graph, True)
        self.assertIn("--preflight-only", script(graph.jobs["production_preflight"]))
        self.assertIn('--expected-version "$CI_COMMIT_TAG"', script(graph.jobs["production_preflight"]))
        self.assertNotIn("--preflight-only", script(graph.jobs["update_nextcloud"]))
        self.assertIn("--store-report artifacts/store-installation.json", script(graph.jobs["update_nextcloud"]))
        self.assertIn("--upgrade-report artifacts/store-upgrade.json", script(graph.jobs["update_nextcloud"]))

    def test_unprotected_requests_and_automatic_tag_pushes_do_not_publish(self):
        cases = [context(protected=False), context(source="web", branch="feature", tag=""),
                 context(source="push"), context(source="api")]
        for environment in cases:
            with self.subTest(environment=environment):
                self.assertEqual(Graph(configuration(), environment).jobs, {})
        self.assertEqual(Graph(configuration("verify"), context(source="push")).jobs, {})

    def test_invalid_or_unforwarded_input_values_are_rejected(self):
        for provided in ({"action": "anything"}, {"release_version": "0.1.6; echo unsafe"},
                         {"previous_version": "v0.1.4"}, {"expected_commit": "short"},
                         {"release_request": "$CI_JOB_TOKEN"}, {"unknown": "value"}, {"action": True}):
            with self.subTest(inputs=provided), self.assertRaises(AssertionError):
                load_config(provided)
        graph = Graph(configuration(), context())
        for job in graph.jobs.values():
            self.assertNotIn("$[[ inputs.", str(job))

    def test_signing_publishing_and_acceptance_download_the_exact_required_artifacts(self):
        graph = Graph(configuration(), context())
        for producer, path in (("source_checks", "artifacts/checks/source.json"),
                               ("source_checks", "artifacts/vansor_relations-0.1.6-unsigned.tar.gz"),
                               ("source_checks", "nextcloud/vansor_relations/js/vansor_relations-main.js")):
            self.assert_artifact(graph, "sign_release", producer, path)
        self.assertIn("--source-report artifacts/checks/source.json", script(graph.jobs["sign_release"]))
        for job in ("publish_appstore", "verify_store_upgrade"):
            self.assert_artifact(graph, job, "native_sqlite", "artifacts/store-baseline.json")
            self.assertIn("--baseline-report artifacts/store-baseline.json", script(graph.jobs[job]))
        self.assert_artifact(graph, "publish_appstore", "sign_release", "artifacts/signed/candidate.tar.gz")
        for job in ("verify_store_installation", "verify_store_upgrade", "update_nextcloud"):
            self.assert_artifact(graph, job, "publish_appstore", "artifacts/store-publication.json")
        self.assert_artifact(graph, "update_nextcloud", "verify_store_installation", "artifacts/store-installation.json")
        self.assert_artifact(graph, "update_nextcloud", "verify_store_upgrade", "artifacts/store-upgrade.json")
        self.assert_artifact(graph, "release_summary", "native_sqlite", "artifacts/browser/report.json")
        self.assert_artifact(graph, "release_summary", "production_preflight", "artifacts/production-preflight.json")

    def test_production_uses_only_protected_host_paths_and_never_container_runtime_setup(self):
        graph = Graph(configuration(), context())
        for name in ("production_preflight", "update_nextcloud"):
            job = graph.jobs[name]
            self.assertEqual(job["tags"], ["nextcloud-production"])
            self.assertEqual(job["before_script"], [])
            self.assertEqual(job["cache"], [])
            self.assertFalse(job["interruptible"])
            self.assertNotIn("npm", script(job))
            self.assertNotIn("ci-runtime.sh", script(job))
        self.assertEqual(graph.jobs["production_preflight"]["environment"], {"name": "production", "action": "verify"})
        self.assertEqual(graph.jobs["update_nextcloud"]["environment"], "production")
        self.assertEqual(graph.jobs["update_nextcloud"]["resource_group"], "nextcloud-production-update")
        self.assertEqual(graph.jobs["docker_review"]["tags"], ["docker-ci"])
        self.assertEqual(graph.jobs["docker_review"]["dependencies"], [])

    def test_secret_environments_are_explicit_and_writes_are_not_interruptible(self):
        request = Graph(configuration(), context(source="web", branch="main", tag=""))
        for name in ("prepare_release", "follow_full_release"):
            self.assertEqual(request.jobs[name]["environment"]["name"], "release-preparation")
            self.assertFalse(request.jobs[name]["interruptible"])
        release = Graph(configuration(), context())
        for name in ("sign_release", "publish_appstore"):
            self.assertEqual(release.jobs[name]["environment"], "release-publication")
            self.assertFalse(release.jobs[name]["interruptible"])
        self.assertNotIn("environment", release.jobs["source_checks"])
        self.assertNotIn("environment", release.jobs["native_sqlite"])

    def test_all_evidence_uploads_survive_failed_jobs_and_summary_collects_every_gate(self):
        graph = Graph(configuration(), context())
        for name, job in graph.jobs.items():
            self.assertEqual(job["artifacts"]["when"], "always", name)
        self.assertEqual(graph.artifact_sources("release_summary"), set(graph.jobs) - {"release_summary"})
        self.assertEqual(graph.jobs["release_summary"]["before_script"], [])
        self.assertEqual(graph.jobs["release_summary"]["image"], "python:3.13-slim")

    def test_missing_mandatory_dependencies_are_real_regression_failures(self):
        config = configuration()
        config["sign_release"]["needs"].remove("native_sqlite")
        with self.assertRaises(AssertionError):
            self.assert_release_graph(Graph(config, context()), True)
        config = configuration()
        config["update_nextcloud"]["needs"].remove("verify_store_upgrade")
        with self.assertRaises(AssertionError):
            self.assert_release_graph(Graph(config, context()), True)
        config = configuration()
        config["production_preflight"]["rules"] = [{"when": "never"}]
        with self.assertRaisesRegex(AssertionError, "Missing mandatory dependency"):
            Graph(config, context())

    def test_matrix_requires_both_declared_php_runtimes_and_unique_receipt_paths(self):
        graph = Graph(configuration(), context())
        self.assertEqual(set(graph.groups["native_php_compatibility"]),
                         {"native_php_compatibility: [8.3]", "native_php_compatibility: [8.5]"})
        for name in graph.groups["native_php_compatibility"]:
            self.assertIn(name, graph.ancestors("sign_release"))
            job = graph.jobs[name]
            self.assertIn("php$VANSOR_PHP_VERSION", script(job))
            self.assertIn("--skip-release-helpers", script(job))
            self.assertEqual(job["before_script"], ["bash scripts/ci-php-runtime.sh"])

    def test_runtime_supplies_yaml_where_release_helper_tests_execute(self):
        self.assertIn("python3-yaml", (ROOT / "scripts/ci-runtime.sh").read_text())
        workflow = yaml.safe_load((ROOT / ".github/workflows/native-ci.yml").read_text())
        found = False
        for job in workflow["jobs"].values():
            prior = []
            for step in job.get("steps", []):
                command = step.get("run", "")
                if "unittest discover -s tests/release" in command:
                    found = True
                    self.assertTrue(any("python -m pip install" in item and "PyYAML==" in item for item in prior))
                prior.append(command)
        self.assertTrue(found)

    def test_rule_parser_rejects_unknown_syntax_and_respects_boolean_precedence(self):
        self.assertTrue(Condition('$CI_COMMIT_TAG =~ /^v[0-9]/ && ("release" == "release" || "" != "")', context()).evaluate())
        self.assertFalse(Condition('"" == "x" || "" == "x" && "a" == "a"', {}).evaluate())
        with self.assertRaises(AssertionError):
            Condition('$CI_COMMIT_TAG unsupported "x"', context()).evaluate()


if __name__ == "__main__":
    unittest.main()
