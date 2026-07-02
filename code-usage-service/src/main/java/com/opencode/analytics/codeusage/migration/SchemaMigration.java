package com.opencode.analytics.codeusage.migration;

import com.opencode.analytics.codeusage.dao.SchemaMigrationMapper;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

@Component
public class SchemaMigration implements ApplicationRunner {
  private final SchemaMigrationMapper mapper;

  public SchemaMigration(SchemaMigrationMapper mapper) {
    this.mapper = mapper;
  }

  @Override
  public void run(ApplicationArguments args) {
    if (mapper.countColumn("opencode_code_usage_event", "event_type") == 0) mapper.addEventTypeColumn();
  }
}
