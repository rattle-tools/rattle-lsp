# Security

Report vulnerabilities privately through GitHub's "Report a vulnerability" on this repository.

The server reads `.rt` files in your workspace. It runs a program only if you configure `buildCommand`,
and then it runs exactly that command in the workspace. A build executes the project's build files and the
Rattle compiler, which upstream says must not be used on untrusted code, so do not configure it for
workspaces you do not trust. The server makes no network requests.
