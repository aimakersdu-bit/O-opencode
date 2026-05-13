---
name: coding_task
description: 执行具体的代码开发任务，并输出结构化的开发记录。
submit: required
example:
  payload:
    task_id: "TASK-101"
    language: "typescript"
    files_changed:
      - "src/main.ts"
    implementation_details: "Implemented the new feature X."
    unit_test_passed: true
---

# 代码开发 Skill

此 Skill 用于记录开发过程中的具体实现细节。

## 任务流程

1. 接收开发任务描述。
2. 编写代码并运行测试。
3. 调用 `skill_submit` 提交结果。

## 提交规范

必须调用 `skill_submit` 并提供符合 frontmatter 中 `example` 结构的 `payload`。
